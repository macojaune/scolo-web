import { createHash, randomUUID } from 'node:crypto'
import type { Client, Row, Transaction } from '@libsql/client'
import { databaseWrite } from '../db/write'
import { consentVersion } from './preferences'

const day = 86_400_000
type Connection = Pick<Client, 'execute'>
export type Message = { subject: string; body: string }
export type Delivery = Message & { amount?: number; id: string; email: string; subscriptionId: string; kind: 'win' | 'reminder' | 'announcement' }

const date = new Intl.DateTimeFormat('fr-FR', { timeZone: 'America/Guadeloupe', day: 'numeric', month: 'long', year: 'numeric' })

/** Only the first settlement of a live round reaches this transaction. */
export async function queueResults(tx: Transaction, data: {
  roundId: string; nextRoundId: string; observedAt: Date; now: number
}) {
  const { roundId, nextRoundId, now } = data
  const when = date.format(data.observedAt)
  // Group by player, including the starting pot already present in each payout.
  await tx.execute({
    sql: `INSERT INTO scolo_email_outbox(id,subscription_id,player_id,kind,event_id,subject,body,created_at,due_at)
      SELECT lower(hex(randomblob(16))),s.id,s.player_id,'win',?,?,?,?,?
      FROM scolo_email_subscriptions s JOIN scolo_predictions b ON b.player_id=s.player_id
      WHERE s.category='wins' AND s.revoked_at IS NULL AND s.version=? AND b.round_id=? AND b.status='won'
      GROUP BY s.id,s.player_id HAVING SUM(b.payout)>0 ON CONFLICT(player_id,kind,event_id) DO NOTHING`,
    args: [roundId,'Ton pari gagnant sur BÈT a milpat',`J’ai croisé un scolo le ${when}. Ton pronostic était parmi les plus proches.`,now,now,consentVersion,roundId],
  })
  await tx.execute({
    sql: `INSERT INTO scolo_email_outbox(id,subscription_id,player_id,kind,event_id,subject,body,created_at,due_at)
      SELECT lower(hex(randomblob(16))),id,player_id,'reminder',?,?,?,?,?
      FROM scolo_email_subscriptions WHERE category='news' AND revoked_at IS NULL AND version=?
      ON CONFLICT(player_id,kind,event_id) DO NOTHING`,
    args: [nextRoundId,'Une nouvelle manche sur BÈT a milpat',
      `J’ai croisé un scolo le ${when}. À ton avis, combien de jours de répit j’aurai cette fois ?`,
      now,now+day,consentVersion],
  })
}

// Count attempted invitations, even when the response was lost. Re-subscribing cannot reset the cap.
const belowLimit = `
  NOT EXISTS (SELECT 1 FROM scolo_email_outbox h WHERE h.player_id=s.player_id
    AND h.attempted_at > ? - CASE WHEN h.kind='win' THEN ${day} ELSE ${7*day} END)
  AND (SELECT COUNT(*) FROM scolo_email_outbox h WHERE h.player_id=s.player_id
    AND h.kind<>'win' AND h.attempted_at > ? - ${30*day}) < 2`

async function audience(db: Connection, now: number) {
  return (await db.execute({
    sql: `SELECT s.id,s.player_id FROM scolo_email_subscriptions s
      WHERE s.category='news' AND s.revoked_at IS NULL AND s.version=?
      AND NOT EXISTS (SELECT 1 FROM scolo_email_outbox h WHERE h.player_id=s.player_id
        AND h.status='pending' AND h.kind IN ('win','announcement'))
      AND ${belowLimit} ORDER BY s.id`, args: [consentVersion,now,now],
  })).rows
}

function revision(message: Message, rows: Row[]) {
  return createHash('sha256').update(JSON.stringify([message.subject,message.body,rows.map(r => r.id)])).digest('hex')
}

export async function previewAnnouncement(db: Connection, message: Message, now = Date.now()) {
  const rows = await audience(db, now)
  return { count: rows.length, revision: revision(message, rows) }
}

export function queueAnnouncement(db: Client, message: Message, expected: string, now = Date.now()) {
  return databaseWrite(db, async tx => {
    const rows = await audience(tx, now)
    if (!rows.length || revision(message, rows) !== expected) return null
    const eventId = randomUUID()
    for (const row of rows) await tx.execute({
      sql: `INSERT INTO scolo_email_outbox(id,subscription_id,player_id,kind,event_id,subject,body,created_at,due_at)
        VALUES (?,?,?,'announcement',?,?,?,?,?)`,
      args: [randomUUID(),row.id!,row.player_id!,eventId,message.subject,message.body,now,now],
    })
    return rows.length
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
      WHERE m.status='pending' AND m.due_at<=? ORDER BY m.kind='win' DESC,m.due_at,m.id LIMIT 1`, args: [clock()],
  })).rows[0]
  if (!candidate) return false
  const id = String(candidate.id)
  // Clerk calls never hold the write lock. Temporary lookup failures leave the message unsent.
  let address: Address | null
  try { address = await transport.resolve(String(candidate.clerk_user_id)) }
  catch {
    await databaseWrite(db, tx => tx.execute({ sql: `UPDATE scolo_email_outbox SET due_at=?,status=CASE WHEN created_at<? THEN 'failed' ELSE 'pending' END
      WHERE id=? AND status='pending'`, args: [clock()+300_000,clock()-2*day,id] }))
    return true
  }
  const delivery = await databaseWrite(db, async tx => {
    const now = clock()
    if (address) {
      // Never transfer consent to a new primary address, even if the old one is restored later.
      await tx.execute({
        sql: `UPDATE scolo_email_subscriptions SET revoked_at=? WHERE revoked_at IS NULL AND address_id<>?
          AND id=(SELECT subscription_id FROM scolo_email_outbox WHERE id=? AND status='pending')`,
        args: [now,address.id,id],
      })
    }
    const row = (await tx.execute({
      sql: `SELECT m.*, CASE m.kind
          WHEN 'win' THEN (SELECT SUM(b.payout) FROM scolo_predictions b
            WHERE b.round_id=m.event_id AND b.player_id=m.player_id AND b.status='won')
          WHEN 'reminder' THEN (SELECT starting_pot FROM scolo_rounds WHERE id=m.event_id)
        END AS ticket_amount
        FROM scolo_email_outbox m JOIN scolo_email_subscriptions s
        ON s.id=m.subscription_id AND s.player_id=m.player_id
        WHERE m.id=? AND m.status='pending' AND m.due_at<=? AND m.created_at>=?
        AND s.revoked_at IS NULL AND s.address_id=? AND s.version=?
        AND s.category=CASE WHEN m.kind='win' THEN 'wins' ELSE 'news' END
        AND (m.kind='win' OR (${belowLimit}))
        AND (m.kind<>'reminder' OR (
          EXISTS (SELECT 1 FROM scolo_rounds r WHERE r.id=m.event_id AND r.status='open')
          AND NOT EXISTS (SELECT 1 FROM scolo_predictions b WHERE b.round_id=m.event_id AND b.player_id=m.player_id)
        ))`, args: [id,now,now-2*day,address?.id ?? null,consentVersion,now,now],
    })).rows[0]
    if (!row || !address) {
      await tx.execute({ sql: "UPDATE scolo_email_outbox SET status='skipped' WHERE id=? AND status='pending' AND due_at<=?", args: [id,now] })
      return null
    }
    await tx.execute({ sql: "UPDATE scolo_email_outbox SET status='sending',attempted_at=? WHERE id=? AND status='pending'", args: [now,id] })
    return { id, email: address.email, amount: row.ticket_amount == null ? undefined : Number(row.ticket_amount), kind: row.kind as Delivery['kind'], subscriptionId: String(row.subscription_id),
      subject: String(row.subject), body: String(row.body) }
  })
  if (!delivery) return true
  const result = await transport.send(delivery).catch(() => ({ status: 'unknown' as const, receipt: undefined }))
  await databaseWrite(db, tx => tx.execute({ sql: 'UPDATE scolo_email_outbox SET status=?,receipt=? WHERE id=?', args: [result.status,result.receipt ?? null,id] }))
  return true
}
