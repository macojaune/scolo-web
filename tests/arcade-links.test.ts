import assert from 'node:assert/strict'
import { test } from 'node:test'
import { linkedGame, leaderboardPath, playPath, SANDALE_LEADERBOARD_PATH } from '../src/game/arcade-links'

test('public leaderboard links use the game name', () => {
  assert.equal(SANDALE_LEADERBOARD_PATH, '/?classement=sandale')
  const unlocked = ['sandale', 'coutelas'] as const
  for (const game of unlocked) {
    assert.equal(leaderboardPath(game), `/?classement=${game}`)
    assert.equal(playPath(game), `/?jeu=${game}`)
    assert.equal(linkedGame(game, unlocked), game)
  }
  for (const value of [undefined, '', '1', '2', '3', '01', 'unknown', 'digrain', ['sandale'], ['sandale', 'coutelas']]) {
    assert.equal(linkedGame(value, unlocked), undefined)
  }
})
