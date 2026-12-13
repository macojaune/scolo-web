import { randomUUID } from 'node:crypto'
import type { Client, Transaction } from '@libsql/client'
import { databaseWrite } from '../db/write'

// A v1 "news" or "wins" choice did not cover mail at every appearance.
export const consentVersion = 2

export async function preferences(db: Client, userId: string) {
  const { rows } = await db.execute({
    sql: `SELECT 1 FROM scolo_email_subscriptions s JOIN scolo_players p ON p.id=s.player_id
      WHERE p.clerk_user_id=? AND s.category='news' AND s.revoked_at IS NULL AND s.version=?`,
    args: [userId,consentVersion],
  })
  return { appearances: rows.length > 0 }
}

async function revoke(tx: Transaction, id: string, now: number) {
  await tx.execute({ sql: 'UPDATE scolo_email_subscriptions SET revoked_at=? WHERE id=? AND revoked_at IS NULL', args: [now,id] })
  await tx.execute({ sql: "UPDATE scolo_email_outbox SET status='skipped' WHERE subscription_id=? AND status='pending'", args: [id] })
}

export function unsubscribe(db: Client, id: string) {
  return databaseWrite(db, tx => revoke(tx,id,Date.now()))
}

export function setPreference(db: Client, userId: string, addressId: string | null, now = Date.now()) {
  return databaseWrite(db, async tx => {
    const player = (await tx.execute({ sql: 'SELECT id FROM scolo_players WHERE clerk_user_id=?', args: [userId] })).rows[0]
    if (!player) throw new Error('Inscription au jeu requise.')
    const active = (await tx.execute({
      sql: 'SELECT id,address_id,version,category FROM scolo_email_subscriptions WHERE player_id=? AND revoked_at IS NULL',
      args: [player.id!],
    })).rows
    let retained = false
    for (const row of active) {
      if (row.category === 'news' && row.version === consentVersion && row.address_id === addressId) retained = true
      else await revoke(tx,String(row.id),now)
    }
    if (addressId && !retained) await tx.execute({
      sql: "INSERT INTO scolo_email_subscriptions(id,player_id,category,address_id,version,accepted_at) VALUES (?,?,'news',?,?,?)",
      args: [randomUUID(),player.id!,addressId,consentVersion,now],
    })
  })
}
