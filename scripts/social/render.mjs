import { spawn } from 'node:child_process'
import { pipeline } from 'node:stream/promises'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { chromium } from '@playwright/test'
import { recap } from './recap.ts'
import { drawFrame, reelDuration } from './scene.mjs'

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const response = await fetch('https://scolo.marvinl.com/api/trpc/app.game?input=%7B%22json%22%3Anull%7D', {
    signal: AbortSignal.timeout(15000), redirect: 'error',
  })
  if (!response.ok) throw new Error(`Lecture de la manche impossible (HTTP ${response.status})`)
  const data = recap((await response.json()).result.data.json)
  const dir = `.local/social/apparition-${data.id}`
  await render(data, dir, process.argv.includes('--reel-only'))
  console.log(dir)
}

export async function render(data, dir, reelOnly = true) {
  await mkdir(dir, { recursive: true })
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
  try {
    const page = await browser.newPage({ offline: true })
    const fonts = await Promise.all(['Medium', 'Bold', 'Black'].map(async name =>
      (await readFile(`node_modules/geist/dist/fonts/geist-sans/Geist-${name}.woff2`)).toString('base64')))
    await page.evaluate(async fonts => {
      await Promise.all(fonts.map(async (font, i) => {
        const face = new FontFace('Geist', `url(data:font/woff2;base64,${font})`, { weight: String([500, 700, 900][i]) })
        document.fonts.add(await face.load())
      }))
    }, fonts)
    async function frame(kind, time = 0) {
      const b64 = await page.evaluate(drawFrame, { kind, time, data, duration: reelDuration })
      return Buffer.from(b64, 'base64')
    }
    if (!reelOnly) {
      for (const kind of ['post', 'story']) await writeFile(`${dir}/${kind}.png`, await frame(kind))
      await writeFile(`${dir}/legende.txt`, data.caption + '\n')
      await writeFile(`${dir}/rappel-brouillon.txt`, data.reminder + '\n')
    }

    const fps = 30
    async function* frames() {
      for (let n = 0; n < fps * reelDuration; n++) yield await frame('reel', n / fps)
    }
    const temp = `${dir}/reel-${process.pid}.mp4`
    const ffmpeg = spawn('ffmpeg', ['-loglevel', 'error', '-y', '-framerate', String(fps), '-f', 'image2pipe',
      '-i', 'pipe:0', '-c:v', 'libx264', '-threads', '4', '-crf', '17', '-pix_fmt', 'yuv420p',
      '-movflags', '+faststart', temp], { stdio: ['pipe', 'ignore', 'inherit'] })
    const done = new Promise((resolve, reject) => {
      ffmpeg.once('error', reject)
      ffmpeg.once('close', code => code === 0 ? resolve() : reject(new Error('Échec de l’encodage vidéo')))
    })
    await Promise.all([done, pipeline(frames(), ffmpeg.stdin)])
    await rename(temp, `${dir}/reel.mp4`)
  } finally {
    await browser.close()
  }
}
