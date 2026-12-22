import type { Client } from '@libsql/client'
import { leaderboardPath, playPath } from '../../game/arcade-links'
import { gameRules, gameScore, rankingOrder, type ArcadeGame } from '../../game/weapons/catalog'
import { unlockedGames } from '../arcade/unlocks'

async function lastEncounter(client: Client, now: number) {
  const { rows } = await client.execute({
    sql: 'SELECT max(created_at) AS observed FROM "scolo-data" WHERE created_at <= ?',
    args: [Math.floor(now / 1000)],
  })
  const observed = rows[0]?.observed
  return observed == null ? null : new Date(Number(observed) * 1000).toISOString()
}

// Same active stakes and distinct players as getPublicGame. The conditional
// starting pot is displayed separately and is not part of the stakes.
async function openRound(client: Client) {
  const { rows } = await client.execute(`
    SELECT r.opened_at, count(DISTINCT p.player_id) AS participants, coalesce(sum(p.stake), 0) AS pot
    FROM scolo_rounds r
    LEFT JOIN scolo_predictions p ON p.round_id = r.id AND p.status = 'active'
    WHERE r.status = 'open' GROUP BY r.id`)
  const row = rows[0]
  if (!row) return null
  return {
    session: {
      status: 'open' as const,
      startedAt: row.opened_at == null ? null : new Date(Number(row.opened_at)).toISOString(),
      participants: Number(row.participants),
    },
    pot: Number(row.pot),
  }
}

async function records(client: Client, game: ArcadeGame) {
  const { rows } = await client.execute({
    sql: `SELECT CASE WHEN display_name IN (user_id, run_id) OR instr(display_name, '@') > 0
                      THEN 'Joueur' ELSE display_name END AS name,
                 elapsed_ms, crushed, points
          FROM scolo_arcade_bests WHERE rules = ?
          ORDER BY ${rankingOrder(game)}, claimed_at ASC, run_id ASC LIMIT 3`,
    args: [gameRules(game)],
  })
  return rows.map((row, index) => ({
    rank: index + 1,
    name: String(row.name),
    score: gameScore(game, { elapsedMs: Number(row.elapsed_ms), crushed: Number(row.crushed), points: Number(row.points) }),
  }))
}

/** Read-only projections. A missing feed never authorizes a game. */
export async function houseSnapshot(client: Client, origin: string, now = Date.now()) {
  const [lastEncounterAt, round, unlocked] = await Promise.all([
    lastEncounter(client, now).catch(() => null),
    openRound(client).catch(() => null),
    unlockedGames(client, now).catch(() => []),
  ])
  const games = await Promise.all(unlocked.map(async id => ({
    id,
    playUrl: new URL(playPath(id), origin).href,
    rankingUrl: new URL(leaderboardPath(id), origin).href,
    top: await records(client, id).catch(() => []),
  })))
  return { lastEncounterAt, session: round?.session ?? null, pot: round?.pot ?? null, games }
}
