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
  const won = result.entries.filter(entry => entry.outcome === 'won')
  const payout = amount.parse(won.reduce((sum, entry) => sum + entry.payout, 0))
  return describe({ id: result.appearanceId, observedAt: result.observedAt, tool: lastAppearance.tool,
    startingPot: round.startingPot, winners: won.length, payout })
}

const event = z.object({
  id: amount.positive(), observedAt: z.string().datetime(), tool: z.string(),
  startingPot: amount, winners: amount, payout: amount,
})

export function productionRecaps(input: unknown, after: number) {
  const { events } = z.object({
    environment: z.literal('prod'), walletMode: z.literal('scolo'), isSimulated: z.literal(false),
    events: z.array(event).max(20),
  }).parse(input)
  return events.map(item => {
    if (item.id <= after) throw new Error('Ordre des apparitions invalide')
    after = item.id
    return describe(item)
  })
}

function describe({ id, observedAt, tool, startingPot, winners, payout }: z.infer<typeof event>) {
  const format = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('fr-FR', {
    timeZone: 'America/Guadeloupe', ...options,
  }).format(new Date(observedAt))
  const date = format({ day: 'numeric', month: 'long', year: 'numeric' })
  const time = format({ hour: '2-digit', minute: '2-digit' }).replace(':', ' h ')
  const tickets = winners === 1 ? '1 ticket gagnant' : winners ? `${winners} tickets gagnants` : 'Aucun ticket gagnant'
  const stakes = winners > 1 ? 'Mises comprises' : 'Mise comprise'
  const prize = winners ? `${tickets} · ${payout} Zikak versé${payout > 1 ? 's' : ''}, ${stakes.toLowerCase()}.` : 'Aucun ticket gagnant cette fois.'
  const invite = `La nouvelle manche démarre avec ${startingPot} Zikak. À ton avis, quand est-ce que je recroise un scolo ?`
  const arcade = tool === 'coutelas'
    ? '\n\nTu as repéré le mini-jeu ? Sur le site, touche le coutelas pour lancer une partie.'
    : ''
  return {
    id, date, time, tickets, payout, stakes, startingPot,
    caption: `J’ai encore croisé un scolo 🫠 Le ${date} à ${time}, en Guadeloupe.\n\n${prize}\n\n${invite}${arcade}\n\nChoisis ta date sur scolo.marvinl.com. Les Zikak sont des points de jeu gratuits, sans argent réel.`,
    reminder: `Objet — Le scolo est revenu. À toi de choisir la prochaine date !\n\nJ’en ai croisé un le ${date} à ${time}. ${invite}\n\nChoisir ma date → https://scolo.marvinl.com/#jeu${arcade}\n\nBÈT a milpat · Macojaune · Points fictifs, sans argent réel.\nTu as choisi les rappels de jeu. Me désinscrire → {{lien_de_desinscription}}`,
  }
}
