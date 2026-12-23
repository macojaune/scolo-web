import type { ArcadeGame } from './weapons/catalog'

export const playPath = (game: ArcadeGame) => `/?jeu=${game}`
export const leaderboardPath = (game: ArcadeGame) => `/?classement=${game}`
export const SANDALE_LEADERBOARD_PATH = leaderboardPath('sandale')

export function linkedGame(value: unknown, unlocked: readonly ArcadeGame[]) {
  return unlocked.find(game => game === value)
}
