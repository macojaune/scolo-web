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
import { dispatchNext, previewAnnouncement, queueAnnouncement, type Delivery, type MailTransport } from '../src/server/mail/outbox'
import { emailHtml, emailText } from '../src/server/mail/template'
import { brevoSender } from '../src/server/mail/brevo'

const start = Date.parse('2030-01-01T12:00:00Z')
const hour = 3600000
const day = 24 * hour
const message = { subject: 'Nouveau jeu', body: 'Le coutelas est disponible.' }

async function fixture(t: TestContext, emailEnabled = true) {
  const directory = await mkdtemp(join(tmpdir(), 'scolo-mail-'))
  const db = createClient({ url: 'file:' + join(directory, 'test.db') })
  t.after(async () => { db.close(); await rm(directory, { recursive: true, force: true }) })
  await migrateGameDatabase(db)
  let now = start
  const service = await createGameService(db, { environment: 'prod', walletMode: 'scolo', emailEnabled, now: () => new Date(now) })
  const roundId = (await service.getPublicGame()).round.id
  const settle = (round = roundId) => service.settleRound({ roundId: round, observedAt: new Date(now-hour), tool: 'sandale' })
  const bet = (userId: string, key: string, days = 1, round = roundId) => service.placePrediction({
    userId, roundId: round, predictedAt: new Date(now+days*day), stake: 1, idempotencyKey: key,
  })
  const enable = async (userId: string, kind: 'wins'|'news' = 'news') => {
    await service.ensurePlayer({ userId })
    await setPreference(db, userId, kind, 'addr-'+userId, now)
  }
  const sent: Delivery[] = []
  const transport: MailTransport = {
    resolve: async user => ({ id: 'addr-'+user, email: user+'@example.invalid' }),
    send: async data => { sent.push(data); return { status: 'accepted', receipt: 'receipt' } },
  }
  const dispatch = (overrides: Partial<MailTransport> = {}) => dispatchNext(db, { ...transport, ...overrides }, () => now)
  const preview = () => previewAnnouncement(db, message, now)
  const queue = async () => queueAnnouncement(db, message, (await preview()).revision, now)
  const rows = async () => (await db.execute('SELECT * FROM scolo_email_outbox')).rows
  return { db, service, sent, dispatch, enable, settle, bet, preview, queue, rows, advance: (ms: number) => { now += ms } }
}

test('existing and newly registered players start opted out, and enabling later never replays old events', async t => {
  const f = await fixture(t)
  await f.bet('alice','bet')
  await migrateGameDatabase(f.db)
  assert.deepEqual(await preferences(f.db,'alice'), { wins:false, news:false })
  f.advance(2*hour)
  await f.settle()
  await f.enable('alice','wins')
  await f.enable('alice')
  await f.settle()
  assert.equal((await f.rows()).length,0)
})

test('one win per player sums winning tickets including starting pot, even on settlement retry and competing workers', async t => {
  const f = await fixture(t)
  for (const user of ['alice','bob']) await f.enable(user,'wins')
  await f.bet('alice','one')
  await f.bet('alice','two')
  await f.bet('bob','three',4)
  f.advance(2*hour)
  await f.settle()
  await f.settle()
  await Promise.all([f.dispatch(),f.dispatch()])
  assert.equal(f.sent.length,1)
  assert.equal(f.sent[0]!.kind,'win')
  assert.equal(f.sent[0]!.email,'alice@example.invalid')
  assert.equal(f.sent[0]!.amount,8)
  assert.match(emailHtml(f.sent[0]!,'https://scolo.marvinl.com','#'),/8 Zikak/)
  assert.equal((await f.rows())[0]!.status,'accepted')
})

test('disabled mode queues nothing and never needs a key', async t => {
  const f = await fixture(t,false)
  await f.enable('alice')
  await f.enable('alice','wins')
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

test('reminders wait 24h and recheck participation in the new round', async t => {
  const f = await fixture(t)
  await f.enable('alice')
  await f.enable('bob')
  f.advance(2*hour)
  const { nextRoundId } = await f.settle()
  await f.bet('bob','bet',2,nextRoundId!)
  f.advance(day-1)
  assert.equal(await f.dispatch(),false)
  f.advance(1)
  await f.dispatch()
  await f.dispatch()
  assert.deepEqual(f.sent.map(m => [m.kind,m.email]),[['reminder','alice@example.invalid']])
})

test('closed rounds and old messages are skipped', async t => {
  const f = await fixture(t)
  await f.enable('alice')
  f.advance(2*hour)
  const { nextRoundId } = await f.settle()
  f.advance(2*hour)
  await f.settle(nextRoundId!)
  f.advance(day)
  await f.dispatch()
  f.advance(2*day)
  await f.dispatch()
  assert.deepEqual((await f.rows()).map(r => r.status),['skipped','skipped'])
})

test('unsubscribe cancels pending mail even during lookup, keeps the other category and cannot revoke a fresh consent', async t => {
  const f = await fixture(t)
  await f.enable('alice')
  await f.enable('alice','wins')
  await f.queue()
  const id = String((await f.rows())[0]!.subscription_id)
  await f.dispatch({ resolve: async () => {
    await unsubscribe(f.db,id)
    return { id:'addr-alice', email:'alice@example.invalid' }
  } })
  assert.equal(f.sent.length,0)
  assert.deepEqual(await preferences(f.db,'alice'),{ wins:true, news:false })
  await f.enable('alice')
  await unsubscribe(f.db,id)
  assert.deepEqual(await preferences(f.db,'alice'),{ wins:true, news:true })
})

test('manual preview binds the message and audience, and concurrent confirmations queue only once', async t => {
  const f = await fixture(t)
  await f.enable('alice')
  const { revision } = await f.preview()
  assert.equal(await queueAnnouncement(f.db,{ ...message, body:'autre contenu' },revision,start),null)
  await f.enable('bob')
  assert.equal(await queueAnnouncement(f.db,message,revision,start),null)
  const current = await f.preview()
  const confirm = () => queueAnnouncement(f.db,message,current.revision,start)
  assert.deepEqual(await Promise.all([confirm(),confirm()]),[2,null])
  assert.equal((await f.rows()).length,2)
})

test('automatic and manual news share 7-day spacing and rolling 30-day cap, including after re-subscription', async t => {
  const f = await fixture(t)
  await f.enable('alice')
  f.advance(2*hour)
  await f.settle()
  f.advance(day)
  await f.dispatch()
  await unsubscribe(f.db,f.sent[0]!.subscriptionId)
  await f.enable('alice')
  f.advance(7*day-1)
  assert.equal((await f.preview()).count,0)
  f.advance(1)
  assert.equal(await f.queue(),1)
  await f.dispatch()
  f.advance(23*day-1)
  assert.equal((await f.preview()).count,0)
  f.advance(1)
  assert.equal((await f.preview()).count,1)
})

test('a different primary address never inherits consent, and ambiguous attempts never auto-retry', async t => {
  const f = await fixture(t)
  await f.enable('alice')
  await f.queue()
  await f.dispatch({resolve: async () => ({ id:'different',email:'other@example.invalid' })})
  assert.equal(f.sent.length,0)
  assert.equal((await f.rows())[0]!.status,'skipped')
  assert.equal((await preferences(f.db,'alice')).news,false)
  await f.enable('bob')
  await f.queue()
  await f.dispatch({ resolve: async () => { throw Error('temporary') } })
  f.advance(hour)
  while (await f.dispatch({send: async () => { throw Error('timeout') }})) { /* drain */ }
  assert.ok((await f.rows()).some(r => r.status==='unknown'))
  assert.equal(await f.dispatch(),false)
})

test('Brevo receives one HTML message, plain text fallback, personal unsubscribe headers and no credentials in the body', async () => {
  const config = { apiKey:'private-key',sender:'sender@example.invalid',origin:'https://scolo.marvinl.com' }
  const delivery: Delivery = { ...message, id:'unique', kind:'announcement', email:'user@example.invalid', subscriptionId:'subscription' }
  const sender = brevoSender(config, async (url, init) => {
    assert.equal(url,'https://api.brevo.com/v3/smtp/email')
    assert.equal(new Headers(init?.headers).get('api-key'),config.apiKey)
    const raw = String(init?.body)
    const data = JSON.parse(raw)
    assert.deepEqual(data.to,[{ email:delivery.email }])
    assert.match(data.htmlContent,/Me désinscrire/)
    assert.match(data.htmlContent,/code=subscription/)
    assert.match(data.htmlContent,/Le coutelas est disponible/)
    assert.doesNotMatch(data.htmlContent,/<(script|img|iframe)\b/i)
    assert.equal(data.headers['List-Unsubscribe-Post'],'List-Unsubscribe=One-Click')
    assert.equal(data.headers['List-Unsubscribe'],'<https://scolo.marvinl.com/api/desinscription?code=subscription>')
    assert.match(data.textContent,/code=subscription/)
    assert.match(data.textContent,/#jeu/)
    assert.ok(!raw.includes(config.apiKey))
    return Response.json({messageId:'ok'},{status:201})
  })
  assert.deepEqual(await sender(delivery),{status:'accepted',receipt:'ok'})
  for (const status of [401,500]) {
    const result = await brevoSender(config,async () => new Response(null,{status}))(delivery)
    assert.equal(result.status,status===401?'failed':'unknown')
  }
})

test('late refunded bets and losers receiving replay bonuses do not trigger wins', async t => {
  const f = await fixture(t)
  for (const user of ['winner','late','loser']) await f.enable(user,'wins')
  await f.bet('winner','win')
  for (const key of ['a','b','c']) await f.bet('loser',key,5)
  f.advance(2*hour)
  await f.bet('late','refund')
  const result = await f.settle()
  assert.equal(result.totalRefunded,1)
  assert.equal(result.totalReplayBonus,2)
  await f.dispatch()
  assert.equal(await f.dispatch(),false)
  assert.deepEqual(f.sent.map(m => m.email),['winner@example.invalid'])
  assert.equal(f.sent[0]!.amount,9)
})

test('a manual announcement takes precedence over a future reminder and does not double-send', async t => {
  const f = await fixture(t)
  await f.enable('alice')
  f.advance(2*hour)
  await f.settle()
  await f.queue()
  await f.dispatch()
  f.advance(day)
  await f.dispatch()
  assert.deepEqual(f.sent.map(m => m.kind),['announcement'])
})

test('HTML escapes all custom content and matches the plain text ticket and links', () => {
  const origin = 'https://scolo.marvinl.com'
  const html = emailHtml({ kind:'announcement',subject:'<script>test</script>',body:'<img src=x>\n& suite' },origin,'#')
  assert.doesNotMatch(html,/<script|<img/)
  assert.match(html,/&lt;img src=x&gt;<br>&amp; suite/)
  const win = { kind:'win',...message,amount:12 } as const
  const reminder = { kind:'reminder',...message,amount:10 } as const
  for (const render of [emailHtml,emailText]) {
    assert.match(render(win,origin,'#'),/12 Zikak/)
    assert.match(render(win,origin,'#'),/#mes-paris/)
    assert.match(render(reminder,origin,'#'),/10 Zikak/)
    assert.match(render(reminder,origin,'#'),/#jeu/)
  }
})
