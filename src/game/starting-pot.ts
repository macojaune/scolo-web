export const STARTING_POT = { amount: 5, maxDistanceDays: 3 } as const

export function distributedPot(result: { pot: number; startingPotDistributed: number }): number {
  return result.pot + result.startingPotDistributed
}
