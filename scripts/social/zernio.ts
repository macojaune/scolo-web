import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { recap } from './recap'

export const channels = ['instagram', 'tiktok'] as const
export type Channel = typeof channels[number]
export type Video = ReturnType<typeof recap>
export const configSchema = z.object({
  after: z.number().int().safe().positive(),
  instagram: z.string().regex(/^[a-f0-9]{24}$/),
  tiktok: z.string().regex(/^[a-f0-9]{24}$/),
  audioId: z.string().regex(/^\d+$/),
})
export type Config = z.infer<typeof configSchema>

export function destination(config: Config, video: Video, url: string, channel: Channel) {
  const platformOptions = channel === 'instagram'
    ? { shareToFeed: true, audioConfiguration: { audioId: config.audioId, audioVolume: 100, videoVolume: 0 } }
    : { draft: true }
  return {
    externalId: `scolo-${video.id}-${channel}`,
    content: video.caption, mediaItems: [{ type: 'video', url }],
    platforms: [{ platform: channel, accountId: config[channel], platformOptions }],
    timezone: 'America/Guadeloupe', publishNow: true,
  }
}

export type Post = ReturnType<typeof destination>
const https = z.string().url().startsWith('https://')
const result = z.object({
  id: z.string().min(1), status: z.string(), externalId: z.string(),
  platforms: z.array(z.object({
    platform: z.string(), accountId: z.string(), status: z.string(),
    platformOptions: z.object({ draft: z.boolean().optional() }).optional(),
  })).length(1),
})

export class DeliveryError extends Error {}

export function zernio(apiKey: string, request = fetch) {
  async function call(path: string, body?: unknown, key?: string) {
    const response = await request('https://api.zernio.com/v2' + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json',
        ...(key ? { 'Idempotency-Key': key } : {}),
      },
      body: JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(45_000),
    })
    if (!response.ok) {
      const code = (await response.json().catch(() => null))?.error?.code
      throw new DeliveryError(`Zernio HTTP ${response.status} ${typeof code === 'string' && /^\w+$/.test(code) ? code : ''}`)
    }
    return response.json()
  }
  return {
    async upload(id: number, bytes: Buffer) {
      const media = z.object({ id: z.string().min(1), uploadUrl: https }).parse(
        await call('/media/uploads', { filename: `scolo-${id}.mp4`, contentType: 'video/mp4', size: bytes.length }, randomUUID()))
      // Never forward the API key to the object store.
      const sent = await request(media.uploadUrl, {
        method: 'PUT', headers: { 'Content-Type': 'video/mp4' }, body: new Uint8Array(bytes),
        redirect: 'error', signal: AbortSignal.timeout(90_000),
      })
      if (!sent.ok) throw new DeliveryError('Transfert vidéo refusé')
      return https.parse((await call('/media/uploads/' + encodeURIComponent(media.id) + '/complete', {})).url)
    },
    async validate(body: Post) {
      const check = await call('/posts/validations', body)
      if (check.valid !== true) throw new DeliveryError('Validation Zernio refusée')
    },
    async find(externalId: string) {
      const query = new URLSearchParams({ externalId, include: 'platformOptions' })
      const posts = z.array(result).max(1).parse((await call('/posts?' + query)).data)
      return posts[0]
    },
    async publish(body: Post) {
      return result.parse(await call('/posts', body, body.externalId))
    },
  }
}
