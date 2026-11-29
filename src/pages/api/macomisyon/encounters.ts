import type { NextApiRequest, NextApiResponse } from 'next'
import { env } from '~/env'
import { getDatabaseClient } from '~/server/db'
import { houseEncounters } from '~/server/game/house-encounters'

export default async function encounters(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET')
    return res.status(405).end()
  }
  const encounters = await houseEncounters(getDatabaseClient(env))
  res.setHeader('Cache-Control', 'public, max-age=10')
  return res.status(200).json({ encounters })
}
