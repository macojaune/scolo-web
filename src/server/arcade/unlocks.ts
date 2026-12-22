import type { Client } from '@libsql/client'
import { z } from 'zod'
import { gameInput, type ArcadeGame } from '../../game/weapons/catalog'
import { houseEncounters } from '../game/house-encounters'

// This rule also runs in read-only projections that don't load the Next runtime.
const campaignStart = z.string().datetime({ offset: true }).parse(
  process.env.SCOLO_CAMPAIGN_START || '2026-10-28T00:00:00-04:00'
)

export function campaignGames(encounters: { tool: string; occurredAt: string }[], now: number, since = Date.parse(campaignStart)) {
  const games = new Set<ArcadeGame>()
  for (const { tool, occurredAt } of encounters) {
    const date = Date.parse(occurredAt)
    if (!(date >= since && date <= now)) continue
    const game = gameInput.safeParse(tool.trim().toLowerCase())
    if (game.success) games.add(game.data)
  }
  return [...games]
}

export async function unlockedGames(client: Client, now = Date.now()) {
  const encounters = await houseEncounters(client, now)
  return campaignGames(encounters.map(({ weapon, occurredAt }) => ({ tool: weapon, occurredAt })), now)
}

export function visibleTool(tool: string, games: ArcadeGame[]) {
  const game = gameInput.safeParse(tool.trim().toLowerCase())
  if (!game.success) return tool
  return games.includes(game.data) ? game.data : 'Non renseigné'
}
