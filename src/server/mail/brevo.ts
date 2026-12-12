import type { Delivery, MailTransport } from './outbox'

export type BrevoConfig = { apiKey: string; sender: string; origin: string }

export function emailText(message: Pick<Delivery, 'kind'|'body'>, origin: string, unsubscribeUrl: string) {
  const win = message.kind === 'win'
  const link = win ? '' : `\n\nJouer sur BÈT a milpat → ${origin}/#jeu`
  const choice = win ? 'les notifications de gains' : 'les rappels et nouveautés'
  return `${message.body}${link}\n\nMarvin · BÈT a milpat\nPoints de jeu gratuits, sans argent réel.\n\nTu as choisi ${choice}.\nMe désinscrire de ces emails → ${unsubscribeUrl}`
}

export function brevoSender(config: BrevoConfig, request: typeof fetch = fetch): MailTransport['send'] {
  return async delivery => {
    const url = `${config.origin}/api/desinscription?code=${delivery.subscriptionId}`
    // Plain text only. No contact import, recipients in common or tracking pixel.
    const response = await request('https://api.brevo.com/v3/smtp/email', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10_000),
      headers: { 'api-key': config.apiKey, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        sender: { name: 'Marvin · BÈT a milpat', email: config.sender },
        to: [{ email: delivery.email }],
        subject: delivery.subject,
        textContent: emailText(delivery, config.origin, url),
        tags: [`scolo-${delivery.kind}`],
        headers: {
          idempotencyKey: delivery.id,
          'List-Unsubscribe': `<${url}>`,
          'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
        },
      }),
    })
    if (!response.ok) {
      await response.body?.cancel()
      return { status: response.status >= 500 ? 'unknown' : 'failed' }
    }
    const result = await response.json() as { messageId?: unknown }
    return typeof result.messageId === 'string' && result.messageId
      ? { status: 'accepted', receipt: result.messageId } : { status: 'unknown' }
  }
}
