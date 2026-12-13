import { z } from 'zod'

// Only carry public, anonymous results into the renderer. A winning ticket
// is not necessarily a distinct player. Refunds and recovery bonuses are separate.
const amount = z.number().int().safe().nonnegative()
const snapshot = z.object({
  environment: z.literal('prod'),
  isSimulated: z.literal(false),
  round: z.object({ id: z.string().min(1), startingPot: amount }),
  lastAppearance: z.object({ id: amount.positive(), tool: z.string() }),
  recentResult: z.object({
    appearanceId: amount.positive(),
    nextRoundId: z.string().min(1),
    observedAt: z.string().datetime(),
    entries: z.array(z.object({
      outcome: z.enum(['won', 'lost', 'refunded']),
      payout: amount,
    })),
  }),
})

export function recap(input: unknown) {
  const { lastAppearance, recentResult: result, round } = snapshot.parse(input)
  if (result.appearanceId !== lastAppearance.id || result.nextRoundId !== round.id) {
    throw new Error('Résultat sans lien avec la dernière apparition ou la manche ouverte.')
  }
  const format = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('fr-FR', {
    timeZone: 'America/Guadeloupe', ...options,
  }).format(new Date(result.observedAt))
  const won = result.entries.filter(entry => entry.outcome === 'won')
  const payout = amount.parse(won.reduce((sum, entry) => sum + entry.payout, 0))
  const date = format({ day: 'numeric', month: 'long', year: 'numeric' })
  const time = format({ hour: '2-digit', minute: '2-digit' }).replace(':', ' h ')
  const tickets = won.length === 1 ? '1 ticket gagnant' : won.length ? `${won.length} tickets gagnants` : 'Aucun ticket gagnant'
  const stakes = won.length > 1 ? 'Mises comprises' : 'Mise comprise'
  const prize = won.length ? `${tickets} · ${payout} Zikak versé${payout > 1 ? 's' : ''}, ${stakes.toLowerCase()}.` : 'Aucun ticket gagnant cette fois.'
  const invite = `La nouvelle manche démarre avec ${round.startingPot} Zikak. À ton avis, quand est-ce que je recroise un scolo ?`
  const arcade = lastAppearance.tool === 'coutelas'
    ? '\n\nTu as repéré le mini-jeu ? Sur le site, touche le coutelas pour lancer une partie.'
    : ''
  return {
    id: result.appearanceId, date, time, tickets, payout, stakes, startingPot: round.startingPot,
    caption: `J’ai encore croisé un scolo 🫠 Le ${date} à ${time}, en Guadeloupe.\n\n${prize}\n\n${invite}${arcade}\n\nChoisis ta date sur scolo.marvinl.com. Les Zikak sont des points de jeu gratuits, sans argent réel.`,
  }
}
