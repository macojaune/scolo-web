import type { NextApiRequest, NextApiResponse } from 'next'
import { applicationOrigin } from '~/config.js'
import { env } from '~/env'
import { getDatabaseClient } from '~/server/db'
import { houseSnapshot } from '~/server/game/house'

export default async function house(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET')
    return res.status(405).end()
  }
  const data = await houseSnapshot(getDatabaseClient(env), applicationOrigin(env))
  res.setHeader('Cache-Control', 'public, max-age=10')
  return res.status(200).json(data)
}
