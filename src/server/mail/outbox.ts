import type { Client, Transaction } from '@libsql/client'
import { z } from 'zod'
import { databaseWrite } from '../db/write'
import { consentVersion } from './preferences'

const day = 86_400_000
export const subject = 'Nouvelle apparition sur BÈT a milpat'
const edition = z.object({
  observedAt: z.string().datetime(),
  startingPot: z.number().int().positive().safe(),
  payout: z.number().int().nonnegative().safe(),
  game: z.literal('coutelas').nullable(),
})
export type AppearanceEmail = z.infer<typeof edition>
export type Delivery = AppearanceEmail & { id: string; email: string; subscriptionId: string; subject: string }

// The first batch with subscribers features the new game. No standalone campaign.
// The decision and all rows for that batch share the settlement transaction.
export async function nextFeature(db: Pick<Client,'execute'>) {
  const { rows } = await db.execute({
    sql: `SELECT 1 FROM scolo_email_outbox m JOIN scolo_email_subscriptions s ON s.id=m.subscription_id
      WHERE m.kind='reminder' AND s.version=? AND json_extract(CASE WHEN json_valid(m.body) THEN m.body END,'$.game')='coutelas' LIMIT 1`,
    args: [consentVersion],
  })
  return rows.length ? null : 'coutelas' as const
}

export async function queueResults(tx: Transaction, data: {
  roundId: string; observedAt: Date; startingPot: number; now: number
}) {
  const game = await nextFeature(tx)
  // V9 stores the immutable personalized edition as JSON in the reminder body.
  await tx.execute({
    sql: `INSERT INTO scolo_email_outbox(id,subscription_id,player_id,kind,event_id,subject,body,created_at,due_at)
      SELECT lower(hex(randomblob(16))),s.id,s.player_id,'reminder',?,?,
        json_object('observedAt',?,'startingPot',?,'game',?,'payout',COALESCE(SUM(b.payout),0)),?,?
      FROM scolo_email_subscriptions s
      LEFT JOIN scolo_predictions b ON b.player_id=s.player_id AND b.round_id=? AND b.status='won'
      WHERE s.category='news' AND s.revoked_at IS NULL AND s.version=?
      GROUP BY s.id,s.player_id ON CONFLICT(player_id,kind,event_id) DO NOTHING`,
    args: [data.roundId,subject,data.observedAt.toISOString(),data.startingPot,game,data.now,data.now,data.roundId,consentVersion],
  })
}

type Address = { id: string; email: string }
export type MailTransport = {
  resolve: (userId: string) => Promise<Address | null>
  send: (delivery: Delivery) => Promise<{ status: 'accepted' | 'failed' | 'unknown'; receipt?: string }>
}

export async function dispatchNext(db: Client, transport: MailTransport, clock = Date.now) {
  const candidate = (await db.execute({
    sql: `SELECT m.id,p.clerk_user_id FROM scolo_email_outbox m JOIN scolo_players p ON p.id=m.player_id
      WHERE m.status='pending' AND m.due_at<=? ORDER BY m.due_at,m.id LIMIT 1`, args: [clock()],
  })).rows[0]
  if (!candidate) return false
  const id = String(candidate.id)
  let address: Address | null
  try { address = await transport.resolve(String(candidate.clerk_user_id)) }
  catch {
    await databaseWrite(db, tx => tx.execute({ sql: `UPDATE scolo_email_outbox SET due_at=?,status=CASE WHEN created_at<? THEN 'failed' ELSE 'pending' END
      WHERE id=? AND status='pending'`, args: [clock()+300_000,clock()-2*day,id] }))
    return true
  }
  const delivery = await databaseWrite(db, async tx => {
    const now = clock()
    const row = (await tx.execute({
      sql: `SELECT m.*,s.address_id FROM scolo_email_outbox m JOIN scolo_email_subscriptions s
        ON s.id=m.subscription_id AND s.player_id=m.player_id
        WHERE m.id=? AND m.status='pending' AND m.due_at<=? AND m.created_at>=?
        AND s.revoked_at IS NULL AND s.version=? AND s.category='news' AND m.kind='reminder'`,
      args: [id,now,now-2*day,consentVersion],
    })).rows[0]
    if (!row || !address || row.address_id !== address.id) {
      if (row && address && row.address_id !== address.id) {
        await tx.execute({ sql: 'UPDATE scolo_email_subscriptions SET revoked_at=? WHERE id=?', args: [now,row.subscription_id!] })
      }
      await tx.execute({ sql: "UPDATE scolo_email_outbox SET status='skipped' WHERE id=? AND status='pending' AND due_at<=?", args: [id,now] })
      return null
    }
    const content = edition.safeParse(parseBody(String(row.body)))
    if (!content.success) {
      await tx.execute({ sql: "UPDATE scolo_email_outbox SET status='failed' WHERE id=?", args: [id] })
      return null
    }
    await tx.execute({ sql: "UPDATE scolo_email_outbox SET status='sending',attempted_at=? WHERE id=? AND status='pending'", args: [now,id] })
    return { ...content.data,id,email:address.email,subscriptionId:String(row.subscription_id),subject:String(row.subject) }
  })
  if (!delivery) return true
  const result = await transport.send(delivery).catch(() => ({ status: 'unknown' as const, receipt: undefined }))
  await databaseWrite(db, tx => tx.execute({ sql: 'UPDATE scolo_email_outbox SET status=?,receipt=? WHERE id=?', args: [result.status,result.receipt ?? null,id] }))
  return true
}

function parseBody(value: string): unknown {
  try { return JSON.parse(value) } catch { return null }
}
