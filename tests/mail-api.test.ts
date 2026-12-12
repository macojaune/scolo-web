import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import type { NextApiRequest, NextApiResponse } from 'next'
import { TRPCError } from '@trpc/server'
import { setPreference, preferences } from '../src/server/mail/preferences'

const directory = await mkdtemp(join(tmpdir(), 'scolo-mail-api-'))
Object.assign(process.env, {
  SCOLO_WALLET_MODE: 'local', SCOLO_ENVIRONMENT: 'local', DATABASE_URL: 'file:' + join(directory,'test.db'),
  APP_URL: 'http://localhost:3092', SCOLO_ADMIN_USER_IDS: 'admin',
  CLERK_SECRET_KEY: 'sk_test_disposable_api_test',
  NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: 'pk_test_' + Buffer.from('example.clerk.accounts.dev$').toString('base64'),
  SCOLO_TWEETS_ENABLED: 'false', SCOLO_EMAILS_ENABLED: 'false', SCOLO_ZIKAK_SYNC_ENABLED: 'false',
})
const { mailRouter } = await import('../src/server/api/routers/mail')
const { getDatabaseClient } = await import('../src/server/db')
const { getGameService } = await import('../src/server/game')
const { env } = await import('../src/env.js')
const { default: handler } = await import('../src/pages/api/desinscription')

const request = (origin = 'http://localhost:3092') => ({
  headers: { host: 'localhost:3092', origin, 'sec-fetch-site': 'same-origin' },
}) as unknown as NextApiRequest
const errorCode = (code: string) => (error: unknown) => error instanceof TRPCError && error.code === code
const message = { subject:'Nouvelle manche', body:'La nouvelle manche est ouverte.' }

test('email preferences belong to the session, and only a same-origin admin can prepare an announcement', async () => {
  const guest = mailRouter.createCaller({ req:request(),userId:null,isAdmin:false })
  await assert.rejects(guest.preferences({viewerId:'alice'}),errorCode('UNAUTHORIZED'))
  const player = mailRouter.createCaller({ req:request(),userId:'alice',isAdmin:false })
  await assert.rejects(player.change({viewerId:'bob',category:'wins',enabled:false}),errorCode('UNAUTHORIZED'))
  await assert.rejects(player.stats(),errorCode('FORBIDDEN'))
  await assert.rejects(player.preview(message),errorCode('FORBIDDEN'))
  await assert.rejects(player.announce({ ...message,revision:'a'.repeat(64) }),errorCode('FORBIDDEN'))
  const foreign = mailRouter.createCaller({ req:request('https://elsewhere.example'),userId:'admin',isAdmin:true })
  await assert.rejects(foreign.preview(message),errorCode('FORBIDDEN'))
})

test('preview never sends, local confirmations are blocked and GET cannot revoke any consent', async t => {
  const db = getDatabaseClient(env)
  t.after(async () => { db.close(); await rm(directory,{ recursive:true,force:true }) })
  await (await getGameService()).ensurePlayer({ userId:'alice' })
  await setPreference(db,'alice','news','address')
  const admin = mailRouter.createCaller({ req:request(),userId:'admin',isAdmin:true })
  await assert.rejects(admin.preview({ ...message,subject:'Invalid\nFrom: another' }),errorCode('BAD_REQUEST'))
  const { count,revision,text } = await admin.preview(message)
  assert.equal(count,1)
  assert.match(text,/lien individuel/)
  await assert.rejects(admin.announce({ ...message,revision }),errorCode('FORBIDDEN'))
  assert.deepEqual(await admin.stats(),{ enabled:false, players:1, wins:0, news:1, pending:0, accepted:0, check:0 })
  const code = String((await db.execute('SELECT id FROM scolo_email_subscriptions')).rows[0]!.id)
  const call = async (method:string, token = code) => {
    let status = 0
    const response = { setHeader() {}, status(value:number) { status=value; return this }, send() {}, end() {} }
    await handler(Object.assign(request(), { method,query:{ code:token } }),response as unknown as NextApiResponse)
    return status
  }
  assert.equal(await call('POST','bad'),400)
  assert.equal(await call('GET'),200)
  assert.equal((await preferences(db,'alice')).news,true)
  assert.equal(await call('POST'),200)
  assert.equal(await call('POST'),200)
  assert.equal((await preferences(db,'alice')).news,false)
})
