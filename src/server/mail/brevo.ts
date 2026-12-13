import { BRAND_NAME, PUBLIC_NAME } from '../../utils/brand'
import { emailHtml, emailText } from './template'
import type { MailTransport } from './outbox'

export type BrevoConfig = { apiKey: string; sender: string; origin: string }

export function brevoSender(config: BrevoConfig, request: typeof fetch = fetch): MailTransport['send'] {
  return async delivery => {
    const url = `${config.origin}/api/desinscription?code=${delivery.subscriptionId}`
    // One recipient per request, HTML with a plain text alternative.
    const response = await request('https://api.brevo.com/v3/smtp/email', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10_000),
      headers: { 'api-key': config.apiKey, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        sender: { name: `${PUBLIC_NAME} · ${BRAND_NAME}`, email: config.sender },
        to: [{ email: delivery.email }],
        subject: delivery.subject,
        htmlContent: emailHtml(delivery, config.origin, url),
        textContent: emailText(delivery, config.origin, url),
        tags: ['scolo-appearance'],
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
