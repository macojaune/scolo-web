import { TRPCError } from '@trpc/server'
import { z } from 'zod'
import { env } from '~/env'
import { adminProcedure, createTRPCRouter, protectedProcedure } from '../trpc'
import { getDatabaseClient } from '../../db'
import { getGameService } from '../../game'
import { preferences, setPreference } from '../../mail/preferences'
import { startEmailWorker, verifiedAddress } from '../../mail/runtime'
import { previewAnnouncement, queueAnnouncement } from '../../mail/outbox'
import { emailHtml, emailText } from '../../mail/template'

const viewer = z.object({ viewerId: z.string().min(1) })
function checkViewer(userId: string, viewerId: string) {
  if (userId !== viewerId) throw new TRPCError({ code: 'UNAUTHORIZED', message: 'Ta session a changé. Recharge la page.' })
}
const message = z.object({
  subject: z.string().trim().min(3).max(100).regex(/^[^\r\n]+$/),
  body: z.string().trim().min(5).max(1500),
})
async function database() {
  await getGameService()
  return getDatabaseClient(env)
}

export const mailRouter = createTRPCRouter({
  preferences: protectedProcedure.input(viewer).query(async ({ ctx, input }) => {
    checkViewer(ctx.userId, input.viewerId)
    return preferences(await database(), ctx.userId)
  }),
  change: protectedProcedure.input(viewer.extend({ category: z.enum(['wins','news']), enabled: z.boolean() }))
    .mutation(async ({ ctx, input }) => {
      checkViewer(ctx.userId, input.viewerId)
      const db = await database()
      const primary = input.enabled ? await verifiedAddress(ctx.userId).catch(() => null) : null
      if (input.enabled && !primary) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Vérifie ton adresse principale dans ton compte puis réessaie.' })
      await setPreference(db, ctx.userId, input.category, primary?.id ?? null)
      return preferences(db, ctx.userId)
    }),
  stats: adminProcedure.query(async () => {
    const db = await database()
    const counts = (await db.execute(`SELECT
      (SELECT COUNT(*) FROM scolo_players) AS players,
      (SELECT COUNT(*) FROM scolo_email_subscriptions WHERE revoked_at IS NULL AND category='wins') AS wins,
      (SELECT COUNT(*) FROM scolo_email_subscriptions WHERE revoked_at IS NULL AND category='news') AS news,
      (SELECT COUNT(*) FROM scolo_email_outbox WHERE status='pending') AS pending,
      (SELECT COUNT(*) FROM scolo_email_outbox WHERE status='accepted') AS accepted,
      (SELECT COUNT(*) FROM scolo_email_outbox WHERE status IN ('failed','sending','unknown')) AS check_count`)).rows[0]!
    return { enabled: env.SCOLO_EMAILS_ENABLED === 'true', players: Number(counts.players), wins: Number(counts.wins),
      news: Number(counts.news), pending: Number(counts.pending), accepted: Number(counts.accepted), check: Number(counts.check_count) }
  }),
  preview: adminProcedure.input(message).mutation(async ({ input }) => {
    const audience = await previewAnnouncement(await database(), input)
    const example = { ...input, kind: 'announcement' as const }
    return { ...audience, subject: input.subject, html: emailHtml(example,env.APP_URL,'#'),
      text: emailText(example, env.APP_URL, '[lien individuel]') }
  }),
  announce: adminProcedure.input(message.extend({ revision: z.string().length(64) })).mutation(async ({ input }) => {
    if (env.SCOLO_EMAILS_ENABLED !== 'true') throw new TRPCError({ code: 'FORBIDDEN', message: 'Les envois sont désactivés.' })
    const db = await database()
    const count = await queueAnnouncement(db, input, input.revision)
    if (!count) throw new TRPCError({ code: 'CONFLICT', message: 'Les destinataires ou le texte ont changé. Vérifie à nouveau l’aperçu.' })
    startEmailWorker(db)?.()
    return { count }
  }),
})
