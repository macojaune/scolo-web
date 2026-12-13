import { TRPCError } from '@trpc/server'
import { z } from 'zod'
import { env } from '~/env'
import { adminProcedure, createTRPCRouter, protectedProcedure } from '../trpc'
import { getDatabaseClient } from '../../db'
import { getGameService } from '../../game'
import { consentVersion, preferences, setPreference } from '../../mail/preferences'
import { verifiedAddress } from '../../mail/runtime'
import { nextFeature, subject } from '../../mail/outbox'
import { emailHtml, emailText } from '../../mail/template'

const viewer = z.object({ viewerId: z.string().min(1) })
function checkViewer(userId: string, viewerId: string) {
  if (userId !== viewerId) throw new TRPCError({ code: 'UNAUTHORIZED', message: 'Ta session a changé. Recharge la page.' })
}
async function database() {
  await getGameService()
  return getDatabaseClient(env)
}

export const mailRouter = createTRPCRouter({
  preferences: protectedProcedure.input(viewer).query(async ({ ctx, input }) => {
    checkViewer(ctx.userId, input.viewerId)
    return preferences(await database(), ctx.userId)
  }),
  change: protectedProcedure.input(viewer.extend({ appearances: z.boolean() }).strict())
    .mutation(async ({ ctx, input }) => {
      checkViewer(ctx.userId, input.viewerId)
      const db = await database()
      const primary = input.appearances ? await verifiedAddress(ctx.userId).catch(() => null) : null
      if (input.appearances && !primary) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Vérifie ton adresse principale dans ton compte puis réessaie.' })
      await setPreference(db, ctx.userId, primary?.id ?? null)
      return preferences(db, ctx.userId)
    }),
  stats: adminProcedure.query(async () => {
    const db = await database()
    const counts = (await db.execute({ sql: `SELECT
      (SELECT COUNT(*) FROM scolo_players) AS players,
      (SELECT COUNT(*) FROM scolo_email_subscriptions WHERE revoked_at IS NULL AND category='news' AND version=?) AS subscribers,
      (SELECT COUNT(*) FROM scolo_email_outbox WHERE status='pending') AS pending,
      (SELECT COUNT(*) FROM scolo_email_outbox WHERE status='accepted') AS accepted,
      (SELECT COUNT(*) FROM scolo_email_outbox WHERE status IN ('failed','sending','unknown')) AS check_count`, args:[consentVersion] })).rows[0]!
    return { enabled: env.SCOLO_EMAILS_ENABLED === 'true', players:Number(counts.players), subscribers:Number(counts.subscribers),
      pending:Number(counts.pending), accepted:Number(counts.accepted), check:Number(counts.check_count) }
  }),
  preview: adminProcedure.input(z.object({ winner:z.boolean() })).query(async ({ input }) => {
    const game = await nextFeature(await database())
    const example = { observedAt:new Date().toISOString(), startingPot:5, payout:input.winner ? 8 : 0, game }
    return { subject, html:emailHtml(example,env.APP_URL,'#'),text:emailText(example,env.APP_URL,'[lien individuel]') }
  }),
})
