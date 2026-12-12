import { randomUUID } from 'node:crypto'
import type { Client, Transaction } from '@libsql/client'
import { databaseWrite } from '../db/write'

export type Category = 'wins' | 'news'
export const consentVersion = 1

export async function preferences(db: Client, userId: string) {
  const { rows } = await db.execute({
    sql: `SELECT category FROM scolo_email_subscriptions s JOIN scolo_players p ON p.id=s.player_id
      WHERE p.clerk_user_id=? AND revoked_at IS NULL`, args: [userId],
  })
  return { wins: rows.some(r => r.category === 'wins'), news: rows.some(r => r.category === 'news') }
}

async function revoke(tx: Transaction, id: string, now: number) {
  await tx.execute({ sql: 'UPDATE scolo_email_subscriptions SET revoked_at=? WHERE id=? AND revoked_at IS NULL', args: [now, id] })
  await tx.execute({ sql: "UPDATE scolo_email_outbox SET status='skipped' WHERE subscription_id=? AND status='pending'", args: [id] })
}

// The random subscription ID is a revocation-only capability. A later opt-in gets a fresh ID.
export function unsubscribe(db: Client, id: string) {
  return databaseWrite(db, tx => revoke(tx, id, Date.now()))
}

export function setPreference(db: Client, userId: string, category: Category, addressId: string | null, now = Date.now()) {
  return databaseWrite(db, async tx => {
    const player = (await tx.execute({ sql: 'SELECT id FROM scolo_players WHERE clerk_user_id=?', args: [userId] })).rows[0]
    if (!player) throw new Error('Inscription au jeu requise.')
    const active = (await tx.execute({
      sql: 'SELECT id,address_id FROM scolo_email_subscriptions WHERE player_id=? AND category=? AND revoked_at IS NULL',
      args: [player.id!,category],
    })).rows[0]
    if (active && addressId === active.address_id) return
    if (active) await revoke(tx, String(active.id), now)
    if (addressId) await tx.execute({
      sql: 'INSERT INTO scolo_email_subscriptions(id,player_id,category,address_id,version,accepted_at) VALUES (?,?,?,?,?,?)',
      args: [randomUUID(),player.id!,category,addressId,consentVersion,now],
    })
  })
}
