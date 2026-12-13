import { randomUUID } from 'node:crypto'
import { brevoSender } from '../src/server/mail/brevo'

// Only synthetic data and Brevo's drop mode. No CLI option can change the recipient.
async function check() {
  const apiKey = process.env.BREVO_API_KEY
  const sender = process.env.SCOLO_EMAIL_FROM
  if (!apiKey || !sender) return 'BREVO_API_KEY et SCOLO_EMAIL_FROM sont requis.'
  const read = (path: 'account' | 'senders') => fetch('https://api.brevo.com/v3/' + path, {
    headers: { 'api-key': apiKey, Accept: 'application/json' },
    signal: AbortSignal.timeout(10000), redirect: 'error',
  })
  const account = await read('account')
  await account.body?.cancel()
  if (!account.ok) return 'Accès au compte refusé (HTTP ' + account.status + ').'
  const response = await read('senders')
  if (!response.ok) return 'Expéditeurs indisponibles (HTTP ' + response.status + ').'
  const data = await response.json() as { senders: { email:string; active:boolean }[] }
  if (!data.senders.some(item => item.active && item.email.toLowerCase() === sender.toLowerCase())) {
    return 'Expéditeur absent ou inactif.'
  }
  const sandbox = brevoSender({ apiKey, sender, origin:'https://scolo.marvinl.com' }, async (url, init) => {
    const body = JSON.parse(String(init?.body))
    body.headers['X-Sib-Sandbox'] = 'drop'
    return fetch(url, { ...init, body:JSON.stringify(body) })
  })
  const result = await sandbox({
    id:randomUUID(), subscriptionId:randomUUID(), email:'scolo-sandbox@example.invalid',
    subject:'Test Scolo', observedAt:new Date().toISOString(), startingPot:5, payout:0, game:null,
  })
  if (result.status !== 'accepted') return 'Test sandbox Brevo non confirmé.'
}

check().catch(() => 'Vérification de Brevo interrompue.').then(error => {
  if (error) { console.error(error); process.exitCode = 1 }
  else console.log('Compte accessible, expéditeur actif et sandbox validée. Aucun email distribué.')
})
