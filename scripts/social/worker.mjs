import { mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { deliver } from './delivery.ts'
import { productionRecaps } from './recap.ts'
import { channels, configSchema, DeliveryError, destination, zernio } from './zernio.ts'

process.umask(0o077)
const home = homedir()
const json = async file => JSON.parse(await readFile(file, 'utf8'))
const config = configSchema.parse(await json(join(home, '.config/scolo-social.json')))
const state = join(home, '.local/state/scolo-social')
const mode = process.argv[2]
if (!['--check', '--run'].includes(mode)) throw new Error('Choisir --check ou --run')

async function save(file, value) {
  await writeFile(file + '.tmp', JSON.stringify(value), { flush: true })
  await rename(file + '.tmp', file)
}

async function events(after) {
  const url = new URL('https://scolo.marvinl.com/api/trpc/app.socialRecaps')
  url.searchParams.set('input', JSON.stringify({ json: { after } }))
  const res = await fetch(url, { signal: AbortSignal.timeout(15000), redirect: 'error', cache: 'no-store' })
  if (!res.ok) throw new DeliveryError('Lecture des manches HTTP ' + res.status)
  return productionRecaps((await res.json()).result.data.json, after)
}

async function run() {
  const { apiKey } = await json(join(home, '.zernio/config.json'))
  if (!apiKey) throw new DeliveryError('Connexion Zernio manquante')
  const api = zernio(apiKey)
  if (mode === '--check') {
    // Use the last published media for validation without uploading or creating anything.
    const last = (await events(Math.max(0, config.after - 2))).at(-1)
    if (!last) throw new DeliveryError('Aucune manche pour la vérification')
    const url = process.env.VALIDATION_VIDEO_URL
    if (!url?.startsWith('https://')) throw new DeliveryError('URL vidéo de contrôle absente')
    for (const channel of channels) {
      await api.validate(destination(config, last, url, channel))
      console.log(channel, 'validation OK', last.id)
    }
    return
  }

  await mkdir(state, { recursive: true })
  // Each durable file also serves as a cursor. Record the whole event before
  // rendering so a failure on one event never blocks collection of the next.
  const ids = (await readdir(state)).filter(name => /^\d+\.json$/.test(name))
    .map(name => parseInt(name, 10)).filter(id => id > config.after).sort((a, b) => a - b)
  const path = id => join(state, id + '.json')
  try {
    for (const video of await events(ids.at(-1) ?? config.after)) {
      await save(path(video.id), { video, receipts: {} })
      ids.push(video.id)
    }
  } catch (error) {
    console.error(error instanceof DeliveryError ? error.message : 'Lecture du flux indisponible')
    process.exitCode = 1
  }
  for (const id of ids) {
    try {
      const item = await json(path(id))
      if (item.video.id !== id) throw new DeliveryError('Numéro de manche incohérent')
      if (item.done || item.nextAttempt > Date.now()) continue
      const dir = join(state, String(id))
      try {
        item.done = await deliver(item, config, api, async () => {
          const { render } = await import('./render.mjs')
          await render(item.video, dir)
          return readFile(join(dir, 'reel.mp4'))
        }, () => save(path(id), item))
        item.failures = 0
        console.log('Apparition', id, ...channels.map(c => c + '=' + item.receipts[c]?.status))
      } catch (error) {
        item.failures = (item.failures ?? 0) + 1
        item.nextAttempt = Date.now() + 60_000 * Math.min(60, 2 ** (item.failures - 1))
        throw error
      } finally {
        await save(path(id), item)
      }
    } catch (error) {
      console.error('Apparition', id, error instanceof DeliveryError ? error.message : 'Traitement impossible')
      process.exitCode = 1
    }
  }
}

await run()
