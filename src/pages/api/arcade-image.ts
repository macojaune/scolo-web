import type { NextApiRequest, NextApiResponse } from 'next'
import { env } from '~/env'
import { unlockedGames } from '~/server/arcade/unlocks'
import { readWeaponImage } from '~/server/arcade/artwork'
import { getDatabaseClient } from '~/server/db'

export default async function image(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader('Cache-Control', 'private, no-store')
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD')
    return res.status(405).end()
  }
  const game = (await unlockedGames(getDatabaseClient(env))).find(id => id === req.query.game)
  if (!game) return res.status(404).end()
  res.setHeader('Content-Type', 'image/png')
  if (req.method === 'HEAD') return res.status(200).end()
  return res.status(200).send(await readWeaponImage(game))
}
