import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { createClient } from '@libsql/client'
import { emailConfiguration } from '../src/config.js'
import { migrateGameDatabase } from '../src/server/db/local-migrations'
import { createGameService } from '../src/server/game/service'
import { preferences, setPreference, unsubscribe } from '../src/server/mail/preferences'
import { dispatchNext, nextFeature, subject, type Delivery, type MailTransport } from '../src/server/mail/outbox'
import { emailHtml, emailText } from '../src/server/mail/template'
import { brevoSender } from '../src/server/mail/brevo'

const start = Date.parse('2030-01-01T12:00:00Z')
const hour = 3600000
const day = 24 * hour
const origin = 'https://scolo.marvinl.com'

async function fixture(t: TestContext, emailEnabled = true) {
  const directory = await mkdtemp(join(tmpdir(), 'scolo-mail-'))
  const db = createClient({ url: 'file:' + join(directory, 'test.db') })
  t.after(async () => { db.close(); await rm(directory, { recursive: true, force: true }) })
  await migrateGameDatabase(db)
  let now = start
  const service = await createGameService(db, { accountBonus: 3, environment: 'prod', walletMode: 'scolo', emailEnabled, now: () => new Date(now) })
  const roundId = (await service.getPublicGame()).round.id
  const settle = (round = roundId) => service.settleRound({ roundId: round, observedAt: new Date(now-hour), tool: 'sandale' })
  const bet = (userId: string, key: string, days = 1, round = roundId) => service.placePrediction({
    userId, roundId: round, predictedAt: new Date(now+days*day), stake: 1, idempotencyKey: key,
  })
  const enable = async (userId: string) => {
    await service.ensurePlayer({ userId })
    await setPreference(db, userId, 'addr-'+userId, now)
  }
  const sent: Delivery[] = []
  const transport: MailTransport = {
    resolve: async user => ({ id: 'addr-'+user, email: user+'@example.invalid' }),
    send: async data => { sent.push(data); return { status: 'accepted', receipt: 'receipt' } },
  }
  const dispatch = (overrides: Partial<MailTransport> = {}) => dispatchNext(db, { ...transport, ...overrides }, () => now)
  const drain = async () => {
    for (let i=0;i<10;i++) if (!await dispatch()) return
    assert.fail('Outbox did not drain')
  }
  const rows = async () => (await db.execute('SELECT * FROM scolo_email_outbox')).rows
  return { db, service, sent, dispatch, enable, settle, bet, drain, rows, advance: (ms: number) => { now += ms } }
}

test('existing and newly registered players start opted out, and enabling later never replays old events', async t => {
  const f = await fixture(t)
  await f.bet('alice','bet')
  await migrateGameDatabase(f.db)
  assert.deepEqual(await preferences(f.db,'alice'), { appearances:false })
  f.advance(2*hour)
  await f.settle()
  await f.enable('alice')
  await f.settle()
  assert.equal((await f.rows()).length,0)
})

test('disabled mode queues nothing and never needs a key', async t => {
  const f = await fixture(t,false)
  await f.enable('alice')
  await f.bet('alice','bet')
  f.advance(2*hour)
  await f.settle()
  assert.equal((await f.rows()).length,0)
  const prod = { SCOLO_WALLET_MODE: 'scolo', SCOLO_ENVIRONMENT: 'prod', APP_URL: 'https://scolo.marvinl.com' } as const
  assert.equal(emailConfiguration(prod),null)
  const enabled = { ...prod, SCOLO_EMAILS_ENABLED:'true', BREVO_API_KEY:'fake', SCOLO_EMAIL_FROM:'sender@example.invalid' } as const
  assert.equal(emailConfiguration(enabled)?.origin,prod.APP_URL)
  assert.throws(() => emailConfiguration({ ...enabled, BREVO_API_KEY:undefined }))
  assert.throws(() => emailConfiguration({ ...enabled, SCOLO_ENVIRONMENT:'dev', APP_URL:'https://dev-scolo.marvinl.com' }))
  assert.throws(() => emailConfiguration({ ...enabled, APP_URL:'https://example.invalid' }))
})

test('one immediate email per subscriber, combined winning tickets and a shared one-time feature', async t => {
  const f = await fixture(t)
  for (const user of ['alice','bob','no-bet']) await f.enable(user)
  await f.bet('alice','one')
  await f.bet('alice','two')
  await f.bet('bob','three',4)
  f.advance(2*hour)
  await f.settle()
  await f.settle()
  await Promise.all([f.dispatch(),f.dispatch()])
  await f.drain()
  assert.equal(f.sent.length,3)
  assert.equal(f.sent.find(d => d.email==='alice@example.invalid')?.payout,8)
  for (const d of f.sent) {
    assert.equal(d.startingPot,5)
    assert.equal(d.game,'coutelas')
    assert.equal(d.subject,subject)
    if (d.email!=='alice@example.invalid') assert.equal(d.payout,0)
    assert.equal(emailHtml(d,origin,'#').includes('8 Zikak'),d.email==='alice@example.invalid')
  }
  assert.equal(new Set(f.sent.map(m => m.email)).size,3)
  f.advance(day)
  assert.equal(await f.dispatch(),false)
  assert.equal((await f.rows()).length,3)
})

test('two close appearances both notify, even if the player bet again, and the feature is not repeated', async t => {
  const f = await fixture(t)
  f.advance(2*hour)
  const first = await f.settle()
  assert.equal(await nextFeature(f.db),'coutelas')
  await f.enable('alice')
  f.advance(2*hour)
  const second = await f.settle(first.nextRoundId!)
  await f.bet('alice','bet',1,second.nextRoundId!)
  f.advance(2*hour)
  await f.settle(second.nextRoundId!)
  await f.drain()
  assert.deepEqual(f.sent.map(m => [m.game,m.startingPot,m.payout]),[['coutelas',15,0],[null,5,16]])
  assert.doesNotMatch(emailHtml(f.sent[1]!,origin,'#'),/coutelas|Nouveau jeu|<img/i)
})

test('old preferences cannot opt players in, and new consent does not revive pending or old links', async t => {
  const f = await fixture(t)
  await f.enable('alice')
  await f.db.execute('UPDATE scolo_email_subscriptions SET version=1')
  assert.deepEqual(await preferences(f.db,'alice'),{appearances:false})
  f.advance(2*hour)
  const before = await f.settle()
  assert.equal((await f.rows()).length,0)
  await f.enable('alice')
  f.advance(2*hour)
  await f.settle(before.nextRoundId!)
  const id = String((await f.rows())[0]!.subscription_id)
  await f.dispatch({ resolve: async () => {
    await unsubscribe(f.db,id)
    return { id:'addr-alice', email:'alice@example.invalid' }
  } })
  assert.equal(f.sent.length,0)
  assert.deepEqual(await preferences(f.db,'alice'),{ appearances:false })
  await f.enable('alice')
  await unsubscribe(f.db,id)
  assert.deepEqual(await preferences(f.db,'alice'),{ appearances:true })
})

test('an address change or an unverified primary never receives the notification', async t => {
  for (const address of [null,{ id:'different',email:'other@example.invalid' }]) {
    const f = await fixture(t)
    await f.enable('alice')
    f.advance(2*hour)
    await f.settle()
    await f.dispatch({resolve:async () => address})
    assert.equal(f.sent.length,0)
    assert.equal((await f.rows())[0]!.status,'skipped')
    if (address) assert.equal((await preferences(f.db,'alice')).appearances,false)
  }
})

test('temporary lookups can retry, ambiguous sends never replay and expired messages are skipped', async t => {
  const f = await fixture(t)
  await f.enable('alice')
  f.advance(2*hour)
  const first = await f.settle()
  await f.dispatch({resolve:async () => {throw Error('offline')}})
  assert.equal(await f.dispatch(),false)
  f.advance(hour)
  await f.dispatch({send:async () => {throw Error('timeout')}})
  assert.equal((await f.rows())[0]!.status,'unknown')
  assert.equal(await f.dispatch(),false)
  f.advance(2*hour)
  await f.settle(first.nextRoundId!)
  f.advance(3*day)
  await f.drain()
  assert.equal(f.sent.length,0)
})

test('late refunds and replay bonuses are excluded from the winning amount', async t => {
  const f = await fixture(t)
  for (const user of ['winner','late','loser']) await f.enable(user)
  await f.bet('winner','win')
  for (const key of ['a','b','c']) await f.bet('loser',key,5)
  f.advance(2*hour)
  await f.bet('late','refund')
  const result = await f.settle()
  assert.equal(result.totalRefunded,1)
  assert.equal(result.totalReplayBonus,2)
  await f.drain()
  assert.equal(f.sent.length,3)
  for (const m of f.sent) assert.equal(m.payout,m.email==='winner@example.invalid'?9:0)
})

test('both formats use local time, only winners see their payout and only featured editions link to the game', () => {
  const message = { observedAt:'2026-12-13T01:03:00Z',game:'coutelas',startingPot:10,payout:8 } as const
  for (const render of [emailHtml,emailText]) {
    const mail = render(message,origin,'#')
    assert.match(mail,/12 décembre à 21\sh\s03/)
    assert.match(mail,/8 Zikak/)
    assert.match(mail,/10(?: |&nbsp;)Zikak/)
    assert.match(mail,/\?jeu=coutelas/)
    assert.match(mail,/\?classement=coutelas/)
    assert.match(mail,/top 3/)
    assert.match(mail,/#jeu/)
    assert.doesNotMatch(render({ ...message,payout:0 },origin,'#'),/mise comprise|8 Zikak|gagnant/i)
    assert.doesNotMatch(render({ ...message,game:null },origin,'#'),/coutelas|top 3/i)
  }
})

test('individual Brevo payload includes a linked screenshot, text alternative and unsubscribe headers', async () => {
  const config = { apiKey:'private-key',sender:'sender@example.invalid',origin }
  const delivery: Delivery = { subject,id:'unique',email:'user@example.invalid',subscriptionId:'subscription',
    observedAt:'2026-12-12T16:21:00Z',game:'coutelas',startingPot:5,payout:0 }
  const sender = brevoSender(config, async (url, init) => {
    assert.equal(url,'https://api.brevo.com/v3/smtp/email')
    assert.equal(new Headers(init?.headers).get('api-key'),config.apiKey)
    const raw = String(init?.body)
    const data = JSON.parse(raw)
    assert.deepEqual(data.to,[{ email:delivery.email }])
    assert.deepEqual(data.sender,{ name:'Macojaune · BÈT a milpat',email:config.sender })
    assert.match(data.textContent,/À bientôt,\nMacojaune/)
    assert.match(data.htmlContent,/<strong>Macojaune<\/strong>/)
    assert.doesNotMatch(raw,/\bMarvin\b/i)
    assert.match(data.htmlContent,/<a href="https:\/\/scolo\.marvinl\.com\/\?jeu=coutelas"[^>]*>\s*<img src="https:\/\/scolo\.marvinl\.com\/emails\/coutelas.png"/)
    assert.equal(data.headers['List-Unsubscribe-Post'],'List-Unsubscribe=One-Click')
    assert.equal(data.headers['List-Unsubscribe'],'<https://scolo.marvinl.com/api/desinscription?code=subscription>')
    assert.match(data.textContent,/code=subscription/)
    assert.match(data.htmlContent,/code=subscription/)
    assert.ok(!raw.includes(config.apiKey))
    return Response.json({messageId:'ok'},{status:201})
  })
  assert.deepEqual(await sender(delivery),{status:'accepted',receipt:'ok'})
  for (const status of [401,500]) {
    const result = await brevoSender(config,async () => new Response(null,{status}))(delivery)
    assert.equal(result.status,status===401?'failed':'unknown')
  }
})
