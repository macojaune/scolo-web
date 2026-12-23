import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { GetServerSidePropsContext, NextApiRequest, NextApiResponse } from 'next'
import { TRPCError } from '@trpc/server'
import { playPath } from '../src/game/arcade-links'
import { advanceRun, createRun } from '../src/game/sandale/engine'

const directory = await mkdtemp(join(tmpdir(), 'scolo-replay-api-'))
const origin = 'http://localhost:3092'
Object.assign(process.env, {
  SCOLO_WALLET_MODE: 'local', SCOLO_ENVIRONMENT: 'local', DATABASE_URL: `file:${join(directory, 'test.db')}`,
  APP_URL: origin, CLERK_SECRET_KEY: 'sk_test_disposable_api_test',
  NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: `pk_test_${Buffer.from('example.clerk.accounts.dev$').toString('base64')}`,
  SCOLO_TWEETS_ENABLED: 'false', SCOLO_ZIKAK_SYNC_ENABLED: 'false', SCOLO_EMAILS_ENABLED: 'false',
  MACOMISYON_HOUSE_URL: '', SCOLO_CAMPAIGN_START: '2026-10-28T00:00:00-04:00',
})
const { env } = await import('../src/env.js')
const { getDatabaseClient } = await import('../src/server/db')
const { arcadeRouter } = await import('../src/server/api/routers/arcade')
const { getSocialPageProps } = await import('../src/server/social/preview-metadata')
const { default: story } = await import('../src/pages/api/sandale-story')
const { default: artwork } = await import('../src/pages/api/arcade-image')
const { getArcadeService } = await import('../src/server/arcade/runtime')
const { createGameService } = await import('../src/server/game/service')
const { campaignGames } = await import('../src/server/arcade/unlocks')
const client = getDatabaseClient(env)
const service = await createGameService(client, { accountBonus: 3 })
after(async () => { client.close(); await rm(directory, { recursive: true, force: true }) })

const req = { method: 'GET', headers: { host: 'localhost:3092', origin }, cookies: {} } as NextApiRequest
const guest = arcadeRouter.createCaller({ req, userId: null, isAdmin: false })
const viewerId = 'test-replay'
const player = arcadeRouter.createCaller({ req, userId: viewerId, isAdmin: false })
const denied = (error: unknown) => error instanceof TRPCError && error.code === 'NOT_FOUND' && !/digrain/i.test(error.message)
const page = (query: Record<string, string>) => getSocialPageProps({ query, resolvedUrl: `/?${new URLSearchParams(query)}` } as GetServerSidePropsContext)

test('campaign begins at local midnight, ignores later encounters and normalizes older weapon names', () => {
  const start = Date.parse('2026-10-28T04:00:00Z')
  const rows = [
    { tool: ' Sandale ', occurredAt: '2026-10-28T04:00:00Z' },
    { tool: 'sandale', occurredAt: '2026-10-28T04:00:00Z' },
    { tool: 'digrain', occurredAt: '2026-10-28T03:59:59Z' },
    { tool: 'coutelas', occurredAt: '2026-10-28T04:00:01Z' },
    { tool: 'capes', occurredAt: '2026-10-28T04:00:00Z' },
  ]
  assert.deepEqual(campaignGames(rows, start), ['sandale'])
  assert.deepEqual(campaignGames(rows, start + 1000, start + 1000), ['coutelas'])
})

test('direct play, legacy links, stories and all arcade procedures refuse locked games before side effects', async () => {
  await client.execute(`INSERT INTO "scolo-data" (tool, created_at) VALUES
    ('digrain', unixepoch('2025-12-09')), ('digrain', unixepoch('2099-12-09')), ('capes', unixepoch('2026-12-01'))`)
  const publicGame = await service.getPublicGame()
  assert.equal(publicGame.lastAppearance?.tool, 'capes')
  assert.equal(publicGame.history.length, 2)
  assert.doesNotMatch(JSON.stringify(publicGame), /digrain/i)
  assert.deepEqual(publicGame.games, [])
  const token = 'a'.repeat(64)
  for (const game of ['digrain', 'sandale', 'coutelas'] as const) {
    await assert.rejects(guest.start({ game }), denied)
    await assert.rejects(guest.leaderboard({ game, viewerId: null }), denied)
    await assert.rejects(guest.standings({ game, viewerId: null, view: 'records' }), denied)
    await assert.rejects(guest.runStandings({ game, viewerId: null, token }), denied)
    await assert.rejects(guest.pending({ game, viewerId: null }), denied)
    await assert.rejects(guest.restore({ game, token }), denied)
    await assert.rejects(guest.finish({ game, token, elapsedMs: 1, actions: [] }), denied)
    await assert.rejects(player.claim({ game, viewerId }), denied)
    await assert.rejects(player.reward({ game, viewerId }), denied)
  }
  await assert.rejects(guest.start(), denied)
  for (const game of ['capes', 'inconnu']) {
    await assert.rejects(guest.start({ game }), (error: unknown) =>
      error instanceof TRPCError && error.code === 'BAD_REQUEST' && !/digrain/i.test(error.message))
  }
  for (const game of ['sandale', 'coutelas', 'digrain', 'inconnu', 'capes']) {
    assert.deepEqual(await page({ jeu: game }), { notFound: true })
    assert.deepEqual(await page({ classement: game }), { notFound: true })
    for (const handler of [story, artwork]) {
      let status = 0
      const res = { setHeader() {}, status(code: number) { status = code; return this }, end() {} } as unknown as NextApiResponse
      await handler({ ...req, query: { game } } as unknown as NextApiRequest, res)
      assert.equal(status, 404)
    }
  }
  for (const classement of ['1', '2', '3']) assert.deepEqual(await page({ classement }), { notFound: true })
  assert.equal((await client.execute('SELECT count(*) n FROM scolo_arcade_runs')).rows[0]?.n, 0)
})

test('replaying the previous game updates only its records and never pays the podium twice', async () => {
  await client.execute(`INSERT INTO "scolo-data" (tool, created_at) VALUES
    ('sandale', unixepoch('2026-11-03')), ('coutelas', unixepoch('2026-12-13'))`)
  const current = await service.getPublicGame()
  assert.equal(current.lastAppearance?.tool, 'coutelas')
  assert.deepEqual(current.games, ['coutelas', 'sandale'])
  assert.equal(playPath('sandale'), '/?jeu=sandale')
  const props = await page({ jeu: 'sandale' })
  assert.ok('props' in props && (await props.props).houseUrl === null)
  assert.ok('props' in await page({ jeu: 'coutelas' }))
  assert.deepEqual(await page({ classement: '2' }), { notFound: true })
  assert.deepEqual(await page({ classement: '1', ref: 'a' }), { redirect: { destination: '/?classement=sandale&ref=a', permanent: false } })
  const arcade = await getArcadeService('sandale')
  for (const expected of [3, 0]) {
    const session = await player.start({ game: 'sandale' })
    const run = createRun(session.seed)
    while (run.status === 'running') advanceRun(run, 20)
    await client.execute({ sql: 'UPDATE scolo_arcade_runs SET started_at = ? WHERE id = ?', args: [Date.now() - run.elapsedMs - 1000, session.id] })
    await player.finish({ game: 'sandale', token: session.token, elapsedMs: run.elapsedMs, actions: [] })
    const result = await arcade.claim(session.token, viewerId, 'Test')
    assert.equal(result.reward.credited, expected)
    assert.equal((await arcade.reward(viewerId, 'Test')).credited, 0)
  }
  assert.equal((await player.standings({ game: 'sandale', viewerId, view: 'records' })).total, 1)
  assert.equal((await player.standings({ game: 'coutelas', viewerId, view: 'records' })).total, 0)
  assert.equal((await client.execute("SELECT COUNT(*) n FROM scolo_wallet_entries WHERE kind='arcade_bonus'")).rows[0]?.n, 1)
  assert.deepEqual((await service.getPublicGame()).round, current.round)
  await client.execute(`DELETE FROM "scolo-data" WHERE tool = 'sandale'`)
  await assert.rejects(guest.start({ game: 'sandale' }), denied)
})
