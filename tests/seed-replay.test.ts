import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { createClient, type Client } from '@libsql/client'
import { createArcadeService } from '../src/server/arcade/service'
import { houseEncounters } from '../src/server/game/house-encounters'
import { seedLocalDemo } from '../src/server/game/seed-local'
import { seedReplayDemo } from '../src/server/game/seed-replay'
import { createGameService } from '../src/server/game/service'

const now = new Date('2026-12-22T12:00:00Z')
const apply = { environment: 'dev', dryRun: false } as const
const coutelas = {
  sql: `INSERT INTO "scolo-data" (created_at, tool) VALUES (?, 'coutelas')`,
  args: [Date.parse('2026-10-28T16:00:00Z') / 1000],
}

async function fixture(t: TestContext, withCoutelas = true) {
  const dir = await mkdtemp(join(tmpdir(), 'scolo-replay-'))
  const client = createClient({ url: `file:${join(dir, 'test.db')}` })
  t.after(async () => { client.close(); await rm(dir, { recursive: true, force: true }) })
  const service = await createGameService(client, { accountBonus: 3, now: () => now })
  if (withCoutelas) await client.execute(coutelas)
  return { client, service }
}

async function checkRecords(client: Client) {
  for (const game of ['sandale', 'coutelas'] as const) {
    const arcade = await createArcadeService(client, undefined, { game })
    const { entries } = await arcade.leaderboard(null)
    assert.deepEqual(entries.map(row => row.rank), [1, 2, 3])
    assert.ok(entries.every(row => row.name.endsWith('· démo')))
    assert.deepEqual(entries.map(row => game === 'sandale' ? row.elapsedMs : row.points),
      game === 'sandale' ? [8400, 6700, 4900] : [400, 200, 100])
  }
  assert.equal((await client.execute('PRAGMA foreign_key_check')).rows.length, 0)
}

test('local seed mirrors the campaign chronology and fills both leaderboards without rewards', async t => {
  const { client, service } = await fixture(t, false)
  assert.equal((await seedLocalDemo(client, now)).status, 'seeded')
  assert.equal((await seedLocalDemo(client, now)).status, 'already-seeded')
  assert.equal((await service.getPublicGame()).lastAppearance?.tool, 'coutelas')
  assert.deepEqual(await houseEncounters(client, now.getTime()), [
    { weapon: 'coutelas', occurredAt: '2026-12-13T09:08:00.000Z' },
    { weapon: 'digrain', occurredAt: '2025-12-09T02:41:48.000Z' },
    { weapon: 'sandale', occurredAt: '2026-11-03T17:43:00.000Z' },
  ])
  await checkRecords(client)
  assert.equal((await client.execute("SELECT * FROM scolo_wallet_entries WHERE kind = 'arcade_bonus'")).rows.length, 0)
})

test('DEV replay fixture is read-only by default and adds only missing records on apply', async t => {
  const { client, service } = await fixture(t)
  await service.ensurePlayer({ userId: 'original' })
  const before = await service.getPublicGame()
  const tables = ['scolo_players', 'scolo_wallets', 'scolo_wallet_entries', 'scolo_rounds', 'scolo_predictions',
    'scolo_arcade_rewards', 'scolo_arcade_game_rewards', 'scolo_email_outbox', 'scolo_tweet_outbox', 'scolo_zikak_jobs']
  const snapshot = () => Promise.all(tables.map(async name => (await client.execute(`SELECT * FROM ${name}`)).rows))
  const original = await snapshot()
  assert.deepEqual(await seedReplayDemo(client, { environment: 'dev' }), { dryRun: true, encounters: 1, records: 6 })
  assert.deepEqual(await service.getPublicGame(), before)
  assert.equal((await client.execute('SELECT * FROM scolo_arcade_runs')).rows.length, 0)
  assert.deepEqual(await seedReplayDemo(client, apply), { dryRun: false, encounters: 1, records: 6 })
  assert.deepEqual(await seedReplayDemo(client, apply), { dryRun: false, encounters: 0, records: 0 })
  const after = await service.getPublicGame()
  assert.deepEqual(after.lastAppearance, before.lastAppearance)
  assert.equal(after.history.length, 2)
  assert.equal(after.history[1]!.occurredAt, '2026-10-28T12:00:00.000Z')
  assert.equal(after.history[1]!.tool, 'sandale')
  assert.equal((await client.execute('SELECT * FROM scolo_history_additions')).rows.length, 1)
  assert.equal((await client.execute('SELECT * FROM scolo_arcade_runs')).rows.length, 6)
  await checkRecords(client)
  assert.deepEqual(await snapshot(), original)
})

test('DEV fixture refuses a different environment or history and rolls back if a record fails', async t => {
  const { client, service } = await fixture(t, false)
  await assert.rejects(seedReplayDemo(client, { environment: 'prod', dryRun: false }), /réservées à DEV/)
  await assert.rejects(seedReplayDemo(client, apply), /coutelas/)
  await client.execute(coutelas)
  await client.execute("CREATE TRIGGER fail_record BEFORE INSERT ON scolo_arcade_bests BEGIN SELECT RAISE(ABORT, 'record failure'); END")
  await assert.rejects(seedReplayDemo(client, apply), /record failure/)
  assert.equal((await service.getPublicGame()).history.length, 1)
  assert.equal((await client.execute('SELECT * FROM scolo_history_additions')).rows.length, 0)
  assert.equal((await client.execute('SELECT * FROM scolo_arcade_runs')).rows.length, 0)
})
