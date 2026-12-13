import assert from 'node:assert/strict'
import { test } from 'node:test'
import { deliver, type RecordState } from '../scripts/social/delivery'
import { productionRecaps } from '../scripts/social/recap'
import { zernio, type Post } from '../scripts/social/zernio'

const config = { after: 71, instagram: 'ig', tiktok: 'tt', audioId: 'music' }
const event = {
  id: 72, observedAt: '2026-12-13T09:08:00.000Z', tool: 'coutelas',
  startingPot: 5, winners: 1, payout: 14, username: 'secret',
}
const feed = { environment: 'prod', walletMode: 'scolo', isSimulated: false, events: [event] }
const video = productionRecaps(feed, 71)[0]!
const media = async () => Buffer.from('mock-video')
const noop = async () => {}
const receipt = (body: Post, status = 'published') => ({
  id: 'post-' + body.externalId, externalId: body.externalId, status,
  platforms: body.platforms.map(p => ({ ...p, status })),
})

test('only ordered production settlements above the cursor reach social media', () => {
  for (const change of [{ environment: 'dev' }, { walletMode: 'local' }, { isSimulated: true },
    { events: [event, event] }, { events: [{ ...event, id: 71 }] }]) {
    assert.throws(() => productionRecaps({ ...feed, ...change }, 71))
  }
  assert.doesNotMatch(JSON.stringify(video), /secret/)
  assert.match(video.caption, /14 Zikak/)
  assert.match(video.caption, /5 Zikak/)
})

test('one upload, same Reel with music on Instagram, TikTok inbox only, no duplicate on replay', async () => {
  const item: RecordState = { video, receipts: {} }
  const created: Post[] = []
  let uploads = 0
  const api = zernio('fake', async (input, init) => {
    const url = new URL(String(input))
    const headers = new Headers(init?.headers)
    if (url.host === 'storage.example') {
      assert.equal(init?.method, 'PUT')
      assert.equal(headers.has('authorization'), false)
      uploads++
      return new Response()
    }
    assert.equal(headers.get('authorization'), 'Bearer fake')
    if (url.pathname === '/v2/media/uploads') return Response.json({ id: 'upload', uploadUrl: 'https://storage.example/file' })
    if (url.pathname.endsWith('/complete')) return Response.json({ url: 'https://storage.example/reel' })
    if (url.pathname.endsWith('/validations')) return Response.json({ valid: true })
    if (init?.method === 'GET') return Response.json({ data: [] })
    const post = JSON.parse(String(init?.body)) as Post
    assert.equal(headers.get('idempotency-key'), post.externalId)
    assert.ok(item.receipts[post.platforms[0]!.platform]?.started)
    created.push(post)
    return Response.json(receipt(post), { status: 202 })
  })
  await assert.rejects(deliver(item, { ...config, after: 72 }, api, media, noop))
  assert.equal(uploads, 0)
  assert.equal(await deliver(item, config, api, media, noop), true)
  assert.equal(await deliver(structuredClone(item), config, api, media, noop), true)
  assert.equal(uploads, 1)
  assert.deepEqual(created.map(post => post.externalId), ['scolo-72-instagram', 'scolo-72-tiktok'])
  assert.deepEqual(created[0]!.platforms[0]!.platformOptions.audioConfiguration,
    { audioId: 'music', audioVolume: 100, videoVolume: 0 })
  assert.deepEqual(created[1]!.platforms, [{ platform: 'tiktok', accountId: 'tt', platformOptions: { draft: true } }])
})

test('lost response reconciles by external ID, acknowledged jobs are never recreated', async () => {
  const item: RecordState = { video, receipts: {} }
  const sent = new Map<string, Post>()
  const api = {
    upload: async () => 'https://storage.example/reel',
    validate: noop,
    find: async (id: string) => sent.has(id) ? receipt(sent.get(id)!) : undefined,
    publish: async (body: Post) => {
      assert.equal(sent.has(body.externalId), false)
      sent.set(body.externalId, body)
      if (body.externalId.endsWith('tiktok')) throw new Error('timeout')
      return receipt(body, 'publishing')
    },
  }
  await assert.rejects(deliver(item, config, api, media, noop, 1), /tiktok/)
  assert.equal(sent.size, 2)
  assert.equal(await deliver(item, config, api, media, noop, 2), true)
  assert.equal(sent.size, 2)
})

test('ambiguous stale create and rejected validation never publish', async () => {
  const item: RecordState = { video, receipts: { instagram: { started: 1 } } }
  let posts = 0
  const api = {
    upload: async () => 'https://storage.example/reel',
    validate: async () => { throw new Error('invalid') },
    find: async () => undefined,
    publish: async (body: Post) => { posts++; return receipt(body) },
  }
  await assert.rejects(deliver(item, config, api, media, noop, 86400001), /Vérifier le reçu/)
  assert.equal(posts, 0)
})
