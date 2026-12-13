import { channels, DeliveryError, destination, type Channel, type Config, type Video, type zernio } from './zernio'

type Receipt = { started: number; postId?: string; status?: string }
export type RecordState = {
  video: Video
  url?: string
  receipts: Partial<Record<Channel, Receipt>>
}
type Api = ReturnType<typeof zernio>

export async function deliver(
  item: RecordState, config: Config, api: Api, media: () => Promise<Buffer>,
  save: () => Promise<void>, now = Date.now(),
) {
  if (item.video.id <= config.after) throw new DeliveryError('Apparition antérieure à l’activation')
  if (!item.url) {
    item.url = await api.upload(item.video.id, await media())
    await save()
  }
  const failures: string[] = []
  for (const channel of channels) {
    const prior = item.receipts[channel]
    if (prior?.status === 'published') continue
    const post = destination(config, item.video, item.url, channel)
    try {
      let remote = await api.find(post.externalId)
      if (!remote) {
        // A missing receipt is ambiguous. Only repeat an identical create inside
        // the provider's 24h idempotency window, never after acknowledgement.
        if (prior?.postId || (prior && now - prior.started >= 23 * 3600_000)) {
          throw new DeliveryError('Vérifier le reçu avant toute reprise')
        }
        await api.validate(post)
        item.receipts[channel] = prior ?? { started: now }
        await save()
        remote = await api.publish(post)
      }
      const target = remote.platforms[0]!
      if (remote.externalId !== post.externalId || target.platform !== channel ||
          target.accountId !== config[channel] || (prior?.postId && remote.id !== prior.postId) ||
          (channel === 'tiktok' && target.platformOptions?.draft === false)) {
        throw new DeliveryError('Destination inattendue')
      }
      const status = target.status
      item.receipts[channel] = { started: prior?.started ?? now, postId: remote.id, status }
      await save()
      if (['failed', 'cancelled', 'partial'].includes(remote.status) || ['failed', 'cancelled'].includes(status)) {
        throw new DeliveryError('Échec distant, vérifier Zernio')
      }
    } catch (error) {
      failures.push(channel + ' ' + (error instanceof DeliveryError ? error.message : 'réponse indisponible'))
    }
  }
  if (failures.length) throw new DeliveryError(failures.join(', '))
  return channels.every(c => item.receipts[c]?.status === 'published')
}
