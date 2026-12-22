import type { Client, Transaction } from '@libsql/client'
import { gameRules } from '../../game/weapons/catalog'
import type { ApplicationEnvironment } from './types'

const fixture = 'fixture-replay-v1'
const podium = [
  { name: 'Lili · démo', sandale: [8400, 9], coutelas: [18600, 2, 400] },
  { name: 'Tijo · démo', sandale: [6700, 6], coutelas: [12400, 1, 200] },
  { name: 'Léna · démo', sandale: [4900, 2], coutelas: [15300, 1, 100] },
] as const

/** Synthetic identities and non-token receipts. Never call claim, reward or a wallet. */
export async function seedArcadeRecords(tx: Transaction, claimedAt: number, dryRun = false) {
  const existing = (await tx.execute({
    sql: 'SELECT rules, user_id FROM scolo_arcade_bests WHERE user_id LIKE ?',
    args: [`${fixture}-%`],
  })).rows
  let records = 0
  for (const game of ['sandale', 'coutelas'] as const) {
    const rules = gameRules(game)
    for (const [index, player] of podium.entries()) {
      const user = `${fixture}-${index}`
      if (existing.some(row => row.rules === rules && row.user_id === user)) continue
      records++
      if (dryRun) continue
      const id = `${user}-${rules}`
      const [elapsed, crushed, points = 0] = player[game]
      await tx.execute({
        sql: `INSERT INTO scolo_arcade_runs
              (id, token_hash, rules, seed, started_at, rate_key, owner_id, elapsed_ms, crushed, points, payload_hash, claimed_by, claimed_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        args: [id, id, rules, index + 1, claimedAt - elapsed, fixture, user, elapsed, crushed, points, fixture, user, claimedAt],
      })
      await tx.execute({
        sql: `INSERT INTO scolo_arcade_bests
              (rules, user_id, display_name, elapsed_ms, crushed, points, claimed_at, run_id)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        args: [rules, user, player.name, elapsed, crushed, points, claimedAt, id],
      })
    }
  }
  return records
}

/** Target the existing DEV history only. Its coutelas predates the real November sandale. */
export async function seedReplayDemo(client: Client, { environment, dryRun = true }: {
  environment: ApplicationEnvironment
  dryRun?: boolean
}) {
  if (environment !== 'dev') throw new Error('Ces données fictives sont réservées à DEV.')
  const observedAt = Date.parse('2026-10-28T12:00:00Z')
  const tx = await client.transaction(dryRun ? 'read' : 'write')
  try {
    const target = await tx.execute({
      sql: `SELECT 1 FROM "scolo-data" WHERE lower(trim(tool)) = 'coutelas' AND created_at = ?
            AND EXISTS (SELECT 1 FROM scolo_rounds WHERE status = 'open' AND opened_at >= ?)`,
      args: [Date.parse('2026-10-28T16:00:00Z') / 1000, observedAt],
    })
    if (!target.rows.length) throw new Error('La rencontre coutelas et la manche attendues sur DEV sont absentes.')
    const collision = (await tx.execute({
      sql: 'SELECT lower(trim(tool)) AS tool FROM "scolo-data" WHERE created_at = ?',
      args: [observedAt / 1000],
    })).rows
    if (collision.some(row => row.tool !== 'sandale')) throw new Error('Une autre rencontre occupe cet instant.')
    const encounters = collision.length ? 0 : 1
    const now = Date.now()
    if (encounters && !dryRun) {
      const appearance = await tx.execute({
        sql: `INSERT INTO "scolo-data" (created_at, tool) VALUES (?, 'sandale') RETURNING id`,
        args: [observedAt / 1000],
      })
      await tx.execute({
        sql: `INSERT INTO scolo_history_additions
              (idempotency_key, observed_at, tool, appearance_id, actor_clerk_user_id, created_at)
              VALUES (?, ?, 'sandale', ?, ?, ?)`,
        args: [fixture, observedAt, appearance.rows[0]!.id!, fixture, now],
      })
    }
    const records = await seedArcadeRecords(tx, now, dryRun)
    await tx.commit()
    return { dryRun, encounters, records }
  } catch (error) { await tx.rollback(); throw error } finally { tx.close() }
}
