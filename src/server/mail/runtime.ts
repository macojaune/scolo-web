import { clerkClient } from '@clerk/nextjs/server'
import type { Client } from '@libsql/client'
import { emailConfiguration } from '../../config.js'
import { env } from '../../env.js'
import { getDatabaseClient } from '../db'
import { brevoSender } from './brevo'
import { dispatchNext } from './outbox'

export async function verifiedAddress(userId: string) {
  const user = await (await clerkClient()).users.getUser(userId)
  const primary = user.emailAddresses.find(e => e.id === user.primaryEmailAddressId)
  if (user.id !== userId || user.banned || user.locked || !primary || primary.verification?.status !== 'verified') return null
  return { id: primary.id, email: primary.emailAddress }
}

const shared = globalThis as typeof globalThis & { scoloEmailWorkers?: WeakMap<Client, () => void> }
const workers = shared.scoloEmailWorkers ??= new WeakMap()

export function startEmailWorker(client: Client) {
  const existing = workers.get(client)
  if (existing) return existing
  const config = emailConfiguration(env)
  if (!config) return
  const transport = { resolve: verifiedAddress, send: brevoSender(config) }
  let busy = false
  const run = async () => {
    if (busy || client.closed) return
    busy = true
    try {
      for (let i = 0; i < 20; i++) {
        if (!await dispatchNext(client, transport)) break
      }
    } catch { console.warn('Scolo : vérifier la file des emails.') }
    finally { busy = false }
  }
  const kick = () => { void run() }
  const timer = setInterval(() => {
    if (client.closed) clearInterval(timer)
    else kick()
  }, 60_000)
  timer.unref()
  workers.set(client, kick)
  kick()
  return kick
}

/** Only wake a worker after the settlement has committed. */
export function notifySubscribers() {
  if (env.SCOLO_EMAILS_ENABLED === 'true') workers.get(getDatabaseClient(env))?.()
}
