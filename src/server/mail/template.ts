import type { Delivery } from './outbox'

type Content = Pick<Delivery, 'kind' | 'body' | 'subject' | 'amount'>

const escape = (text: string) => text.replaceAll('&','&amp;').replaceAll('<','&lt;')
  .replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;')

const muted = '#bcbcbc'
const yellow = '#facc15'
const font = 'Geist,Arial,Helvetica,sans-serif'

function copy(message: Content, origin: string) {
  const win = message.kind === 'win'
  const news = message.kind === 'announcement'
  const amount = message.amount
  if (!news && (!Number.isSafeInteger(amount) || !amount || amount < 1)) throw new Error('Montant du ticket invalide.')
  return {
    label: win ? 'Résultat' : news ? 'Nouveauté' : 'Nouvelle manche',
    title: win ? 'Bien joué !' : news ? message.subject : 'Il est revenu.',
    category: win ? 'les notifications de gains' : 'les rappels et nouveautés',
    button: win ? 'Voir mes paris' : news ? 'Découvrir le jeu' : 'Choisir ma date',
    url: origin + (win ? '/#mes-paris' : '/#jeu'),
    ticket: news ? null : {
      label: win ? 'Sur ton compte de jeu' : 'Cagnotte de départ',
      value: String(amount),
      note: win ? 'Mise comprise' : 'Les paris sont ouverts',
    },
  }
}

export function emailText(message: Content, origin: string, unsubscribeUrl: string) {
  const { title, ticket, button, url, category } = copy(message,origin)
  const amount = ticket ? `\n\n${ticket.label} · ${ticket.value} Zikak · ${ticket.note}` : ''
  return `${title}\n\n${message.body}${amount}\n\n${button} → ${url}\n\nMarvin · BÈT a milpat\nPoints de jeu gratuits, sans argent réel.\n\nTu as choisi ${category}.\nMe désinscrire de ces emails → ${unsubscribeUrl}`
}

// Real text and table cells keep the ticket readable even without images or embedded styles.
function receipt(ticket: NonNullable<ReturnType<typeof copy>['ticket']>) {
  const size = ticket.value.length > 10 ? 20 : ticket.value.length > 5 ? 30 : 56
  return `<tr><td style="padding-top:24px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${yellow}" style="width:100%;border-radius:12px;background:${yellow};color:#000;font-family:${font}">
      <tr><td align="center" colspan="3" style="padding:22px 10px 0;font-size:11px;line-height:16px;letter-spacing:1.6px;text-transform:uppercase;font-weight:bold">${ticket.label}</td></tr>
      <tr><td align="center" colspan="3" style="padding:5px 8px 10px;font-size:${size}px;font-weight:800;letter-spacing:-.05em;line-height:1.1;overflow-wrap:anywhere">${ticket.value} Zikak</td></tr>
      <tr aria-hidden="true">
        <td width="11" height="22" bgcolor="#000000" style="border-radius:0 12px 12px 0;font-size:1px">&nbsp;</td>
        <td style="padding:0 10px"><div style="font-size:0;line-height:0;border-top:1px dashed #806916">&nbsp;</div></td>
        <td width="11" height="22" bgcolor="#000000" style="border-radius:12px 0 0 12px;font-size:1px">&nbsp;</td>
      </tr>
      <tr><td align="center" colspan="3" style="padding:1px 12px 17px;font-size:14px;line-height:20px;font-weight:bold">${ticket.note}</td></tr>
    </table>
  </td></tr>`
}

export function emailHtml(message: Content, origin: string, unsubscribeUrl: string) {
  const { title, label, ticket, button, url, category } = copy(message,origin)
  const preheader = ticket ? `${ticket.label} · ${ticket.value} Zikak · ${ticket.note}` : message.body.slice(0,100)
  const body = escape(message.body).replace(/\r?\n/g,'<br>')
  return `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark"><title>${escape(message.subject)}</title>
<style>@media(max-width:480px){.pad{padding:24px 20px!important}.headline{font-size:36px!important}.action{display:block!important;text-align:center}}</style>
</head><body style="margin:0;padding:0;background:#000;color:#fff">
<div style="display:none;font-size:1px;max-height:0;overflow:hidden;mso-hide:all">${escape(preheader)}</div>
<table role="presentation" bgcolor="#000000" width="100%" cellpadding="0" cellspacing="0" style="background:#000;width:100%"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;table-layout:fixed">
<tr><td class="pad" style="padding:30px 36px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="width:100%;table-layout:fixed;color:#fff;font-family:${font}">
<tr><td style="border-bottom:1px solid #38342a;padding-bottom:19px">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="width:100%;font-family:${font}">
    <tr><td style="color:#fff;font-size:29px;font-weight:900;letter-spacing:-1.6px;white-space:nowrap">BÈT<span style="font-weight:bold;font-size:14px;letter-spacing:-.4px;color:${yellow}">&nbsp; a milpat</span></td>
    <td align="right" style="font-size:10px;font-weight:bold;letter-spacing:1.4px;text-transform:uppercase;color:${muted};padding-left:12px">${label}</td></tr>
  </table>
</td></tr>
<tr><td style="padding-top:28px;word-break:break-word;overflow-wrap:anywhere">
  <h1 class="headline" style="margin:0;font:800 44px/1.06 ${font};letter-spacing:-.045em;color:${ticket ? '#fff' : yellow}">${escape(title)}</h1>
  <p style="font-size:17px;line-height:1.5;margin:13px 0 0;color:#e5e5e5">${body}</p>
</td></tr>
${ticket ? receipt(ticket) : ''}
<tr><td style="padding:24px 0 0">
  <a class="action" href="${escape(url)}" style="display:inline-block;background:${ticket ? '#000' : yellow};border:1px solid ${ticket ? '#625a41' : yellow};border-radius:6px;padding:14px 22px;text-decoration:none;color:${ticket ? '#fff' : '#000'};font-size:16px;line-height:20px;font-weight:bold">${button} &nbsp; <span style="color:${ticket ? yellow : '#000'}">→</span></a>
</td></tr>
<tr><td style="padding:24px 0 22px;color:#fff;font-size:16px;line-height:22px">À bientôt,<br><strong>Marvin</strong></td></tr>
<tr><td style="border-top:1px solid #38342a;padding-top:18px;color:${muted};font-size:13px;line-height:1.6">
  Points de jeu gratuits, sans argent réel.<br>Tu as choisi ${category}.<br>
  <a href="${escape(unsubscribeUrl)}" style="color:${muted};text-decoration:underline">Me désinscrire de ces emails</a>
</td></tr>
</table></td></tr></table></td></tr></table></body></html>`
}
