import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { createClient } from '@libsql/client'
import type { NextApiRequest, NextApiResponse } from 'next'
import { gameRules, gameScore } from '../src/game/weapons/catalog'
import { createArcadeService } from '../src/server/arcade/service'

const directory = await mkdtemp(join(tmpdir(), 'scolo-house-'))
const origin = 'http://localhost:3092'
Object.assign(process.env, {
  SCOLO_WALLET_MODE: 'local', SCOLO_ENVIRONMENT: 'local', DATABASE_URL: `file:${join(directory, 'test.db')}`,
  APP_URL: origin, CLERK_SECRET_KEY: 'sk_test_disposable_api_test',
  NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: `pk_test_${Buffer.from('example.clerk.accounts.dev$').toString('base64')}`,
  SCOLO_CAMPAIGN_START: '2026-10-28T00:00:00-04:00',
  SCOLO_TWEETS_ENABLED: 'false', SCOLO_ZIKAK_SYNC_ENABLED: 'false', SCOLO_EMAILS_ENABLED: 'false',
})
const { createGameService } = await import('../src/server/game/service')
const { default: house } = await import('../src/pages/api/macomisyon/house')
const { houseSnapshot } = await import('../src/server/game/house')
const { getDatabaseClient } = await import('../src/server/db')
const { env } = await import('../src/env.js')
const client = getDatabaseClient(env)
after(async () => { client.close(); await rm(directory, { recursive: true, force: true }) })

async function request(method: string) {
  const headers: Record<string, string> = {}
  const response = {
    code: 0, headers, body: undefined as unknown,
    status(code: number) { this.code = code; return this },
    setHeader(name: string, value: string) { headers[name] = value },
    json(body: unknown) { this.body = body },
    end() {},
  }
  await house({ method, headers: { host: 'foreign.example' } } as NextApiRequest, response as unknown as NextApiResponse)
  return response
}

test('GET only, short public cache and no initialization or fabricated zeros on an unavailable database', async () => {
  for (const method of ['POST', 'HEAD', 'DELETE']) {
    const response = await request(method)
    assert.equal(response.code, 405)
    assert.equal(response.headers.Allow, 'GET')
  }
  const response = await request('GET')
  assert.equal(response.code, 200)
  assert.equal(response.headers['Cache-Control'], 'public, max-age=10')
  assert.deepEqual(response.body, { lastEncounterAt: null, session: null, pot: null, games: [] })
  assert.deepEqual((await client.execute("SELECT name FROM sqlite_master WHERE type = 'table'")).rows, [])
})

test('house matches active stakes, distinct participants and the public record podium, independent of the last tool', async () => {
  const now = new Date('2026-12-20T14:00:00Z')
  const service = await createGameService(client, { accountBonus: 3, now: () => now })
  const { round } = await service.getPublicGame()
  const empty = await houseSnapshot(client, origin, now.getTime())
  assert.equal(empty.pot, 0)
  assert.equal(empty.session?.participants, 0)
  for (const [index, userId] of ['alice', 'alice', 'bob'].entries()) {
    await service.placePrediction({ userId, roundId: round.id, predictedAt: now, stake: 1, idempotencyKey: `bet-${index}` })
  }
  await client.execute(`INSERT INTO "scolo-data" (tool, created_at) VALUES
    ('digrain', unixepoch('2025-12-09')), ('sandale', unixepoch('2026-11-03')),
    ('coutelas', unixepoch('2026-12-13')), ('capes', unixepoch('2026-12-19')),
    ('digrain', unixepoch('2099-01-01')), ('sandale', NULL)`)
  const records = [
    [gameRules('sandale'), 'A', 10_400, 0], [gameRules('sandale'), 'B', 11_400, 0],
    [gameRules('sandale'), 'C', 11_400, 0], [gameRules('sandale'), 'D', 9_000, 0],
    [gameRules('coutelas'), 'E', 30_000, 130], [gameRules('coutelas'), 'private@example.test', 20_000, 130],
    ['coutelas-v2', 'Archive', 30_000, 999], [gameRules('digrain'), 'Secret', 30_000, 555],
  ] as const
  for (const [index, [rules, name, elapsed, points]] of records.entries()) {
    const id = `private-run-${index}`
    await client.execute({
      sql: 'INSERT INTO scolo_arcade_runs (id, token_hash, rules, seed, started_at, rate_key) VALUES (?, ?, ?, 1, 0, ?)',
      args: [id, id, rules, id],
    })
    await client.execute({
      sql: `INSERT INTO scolo_arcade_bests (rules, user_id, display_name, elapsed_ms, crushed, points, claimed_at, run_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [rules, `private-user-${index}`, name, elapsed, index, points, index, id],
    })
  }
  const bets = (await service.getPublicGame()).round
  const board = await (await createArcadeService(client)).leaderboard(null)
  const data = await houseSnapshot(client, origin, now.getTime())
  assert.equal(data.lastEncounterAt, '2026-12-19T00:00:00.000Z')
  assert.deepEqual(data.session, { startedAt: bets.openedAt, status: 'open', participants: bets.participantCount })
  assert.equal(data.pot, bets.pot)
  assert.equal(data.games.length, 2)
  assert.deepEqual(data.games.find(game => game.id === 'sandale'), {
    id: 'sandale', playUrl: `${origin}/?jeu=sandale`, rankingUrl: `${origin}/?classement=sandale`,
    top: board.entries.slice(0, 3).map(entry => ({ rank: entry.rank, name: entry.name, score: gameScore('sandale', entry) })),
  })
  assert.deepEqual(data.games.find(game => game.id === 'coutelas')?.top, [
    { rank: 1, name: 'Joueur', score: '130 pts' }, { rank: 2, name: 'E', score: '130 pts' },
  ])
  assert.doesNotMatch(JSON.stringify(data), /alice|bob|private|@|digrain|Secret|Archive|user_id|run_id/i)
  assert.deepEqual((await service.getPublicGame()).round, bets)
})

test('missing history never hides known bets or unlocks games, and prior rounds are not current', async t => {
  const db = createClient({ url: ':memory:' })
  t.after(() => db.close())
  await db.execute('CREATE TABLE scolo_rounds (id INTEGER, opened_at INTEGER, status TEXT)')
  await db.execute('CREATE TABLE scolo_predictions (round_id INTEGER, player_id INTEGER, stake INTEGER, status TEXT)')
  await db.execute("INSERT INTO scolo_rounds VALUES (1, 1000, 'settled'), (2, 2000, 'open')")
  await db.execute(`INSERT INTO scolo_predictions VALUES (1, 1, 10, 'won'), (2, 2, 12, 'active'), (2, 3, 3, 'refunded')`)
  assert.deepEqual(await houseSnapshot(db, origin), {
    lastEncounterAt: null, session: { startedAt: '1970-01-01T00:00:02.000Z', status: 'open', participants: 1 },
    pot: 12, games: [],
  })
  await db.execute("UPDATE scolo_rounds SET status = 'settled' WHERE id = 2")
  assert.deepEqual(await houseSnapshot(db, origin), { lastEncounterAt: null, session: null, pot: null, games: [] })
})

test('unavailable rankings or bets do not hide known encounters and links', async t => {
  const db = createClient({ url: ':memory:' })
  t.after(() => db.close())
  await db.execute('CREATE TABLE "scolo-data" (tool TEXT, created_at INTEGER)')
  await db.execute(`INSERT INTO "scolo-data" VALUES ('sandale', unixepoch('2026-11-03'))`)
  const snapshot = await houseSnapshot(db, origin, Date.parse('2026-12-22'))
  assert.deepEqual(snapshot, {
    lastEncounterAt: '2026-11-03T00:00:00.000Z', session: null, pot: null,
    games: [{ id: 'sandale', playUrl: `${origin}/?jeu=sandale`, rankingUrl: `${origin}/?classement=sandale`, top: [] }],
  })
})
