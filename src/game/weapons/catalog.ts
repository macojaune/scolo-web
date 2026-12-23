import { z } from 'zod'
import { SCORE_RULESET, formatDuration } from '../sandale/engine'
const games = ['sandale', 'coutelas', 'digrain'] as const
export type ArcadeGame = typeof games[number]
// Zod enum errors would advertise the entire catalog, including locked games.
export const gameInput = z.string().refine((value): value is ArcadeGame => games.some(game => game === value), 'Jeu indisponible.')
export const weaponRulesVersion = { digrain: 1, coutelas: 3 } as const
export const gameRules = (game: ArcadeGame) => game === 'sandale' ? SCORE_RULESET : `${game}-v${weaponRulesVersion[game]}`
export const gameTitle = (game: ArcadeGame) => ({ sandale: 'Sandale', digrain: 'Digrain', coutelas: 'Coutelas' })[game]
export const gameLabel = (game: ArcadeGame) => ({ sandale: 'la sandale', digrain: 'Digrain', coutelas: 'le coutelas' })[game]
export const gameScore = (game: ArcadeGame, score: { elapsedMs: number; crushed?: number; points?: number }) => game === 'sandale' ? formatDuration(score.elapsedMs) : game === 'digrain' ? `${score.points === undefined ? score.crushed ?? 0 : Math.round(score.points / 100)} scolos` : `${score.points ?? 0} pts`

export const rankingOrder = (game: ArcadeGame) => game === 'sandale' ? 'elapsed_ms DESC, crushed DESC' : 'points DESC, elapsed_ms ASC'
