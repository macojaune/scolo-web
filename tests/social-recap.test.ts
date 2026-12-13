import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { recap } from '../scripts/social/recap'

const result = {
  appearanceId: 7, nextRoundId: 'next', observedAt: '2026-12-13T01:21:00.000Z',
  entries: [
    { outcome: 'won', payout: 4, playerName: 'private-name' },
    { outcome: 'refunded', payout: 6, playerName: 'other-name' },
    { outcome: 'lost', payout: 0 },
  ],
  replayBonuses: [{ amount: 2 }],
}
const game = {
  environment: 'prod', isSimulated: false, lastAppearance: { id: 7, tool: 'coutelas' },
  round: { id: 'next', startingPot: 10, pot: 6 }, recentResult: result,
}

test('the public recap separates the new endowment, prizes and refunds and omits identities', () => {
  const post = recap(game)
  assert.equal(post.date, '12 décembre 2026')
  assert.equal(post.time, '21 h 21')
  assert.equal(post.tickets, '1 ticket gagnant')
  assert.equal(post.payout, 4)
  assert.equal(post.startingPot, 10)
  assert.doesNotMatch(JSON.stringify(post), /private-name|other-name/)
  assert.match(post.reminder, /lien_de_desinscription/)
})

test('multiple winning tickets are never assumed to represent different players', () => {
  const post = recap({ ...game, recentResult: { ...result, entries: [result.entries[0], ...result.entries] } })
  assert.equal(post.tickets, '2 tickets gagnants')
  assert.equal(post.payout, 8)
})

test('an empty or fully refunded round announces no winner', () => {
  for (const entries of [[], [result.entries[1]]]) {
    const post = recap({ ...game, recentResult: { ...result, entries } })
    assert.equal(post.payout, 0)
    assert.equal(post.tickets, 'Aucun ticket gagnant')
    assert.doesNotMatch(post.caption, /versés/)
  }
})

test('simulated, historic and incomplete results cannot produce a recap', () => {
  for (const change of [
    { isSimulated: true }, { environment: 'dev' }, { lastAppearance: { id: 8, tool: 'coutelas' } },
    { round: { id: 'different', startingPot: 5 } }, { recentResult: null },
  ]) assert.throws(() => recap({ ...game, ...change }))
})

test('the mini-game hint only appears while the corresponding trigger is visible', () => {
  assert.match(recap(game).reminder, /mini-jeu/)
  assert.doesNotMatch(recap({ ...game, lastAppearance: { id: 7, tool: 'sandale' } }).caption, /coutelas/)
})
