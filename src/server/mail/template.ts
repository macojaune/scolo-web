import { PUBLIC_NAME } from '../../utils/brand'
import { leaderboardPath } from '../../game/arcade-links'
import { subject, type AppearanceEmail } from './outbox'

const escape = (text: string) => text.replaceAll('&','&amp;').replaceAll('<','&lt;')
  .replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;')

const muted = '#bcbcbc'
const yellow = '#facc15'
const font = 'Geist,Arial,Helvetica,sans-serif'
const date = new Intl.DateTimeFormat('fr-FR', { timeZone:'America/Guadeloupe',day:'numeric',month:'long' })
const time = new Intl.DateTimeFormat('fr-FR', { timeZone:'America/Guadeloupe',hour:'2-digit',minute:'2-digit' })
const podium = 'Entre dans le top 3 pour gagner jusqu’à 3 Zikak au total sur ce jeu.'
const signature = 'Tu reçois cet email à chaque nouvelle apparition.'

function copy(message: AppearanceEmail, origin: string) {
  const instant = new Date(message.observedAt)
  const intro = `J’ai croisé un scolo le ${date.format(instant)} à ${time.format(instant).replace(':',' h ')}. Le compteur repart à zéro.`
  const pot = `La nouvelle manche démarre avec ${message.startingPot} Zikak.`
  return {
    intro, pot,
    ticket: message.payout > 0 ? {
      label: 'Ton pari est gagnant', value:String(message.payout), note:'Sur ton compte, mise comprise',
    } : null,
    play: origin + '/#jeu',
    arcade: origin + '/?jeu=coutelas',
    board: origin + leaderboardPath('coutelas'),
  }
}

export function emailText(message: AppearanceEmail, origin: string, unsubscribeUrl: string) {
  const { intro,pot,ticket,play,arcade,board } = copy(message,origin)
  const parts = ['Il est revenu.',intro]
  if (ticket) parts.push(`${ticket.label} ! Tu as reçu ${ticket.value} Zikak, mise comprise.`)
  parts.push(pot + ' À ton avis, quand est-ce que je le recroise ?', 'Choisir ma date → ' + play)
  if (message.game === 'coutelas') parts.push('Nouveau jeu · Le Coutelas', 'Jouer au Coutelas → ' + arcade, podium, 'Voir le classement → ' + board)
  parts.push(`À bientôt,\n${PUBLIC_NAME}`, 'Points de jeu gratuits, sans argent réel.\n' + signature + '\nMe désinscrire → ' + unsubscribeUrl)
  return parts.join('\n\n')
}

function newGame(origin: string, arcade: string, board: string) {
  return `<tr><td style="padding-top:30px">
    <div style="border-top:1px solid #38342a;padding-top:24px;color:${yellow};font-weight:bold;font-size:11px;letter-spacing:1.6px;text-transform:uppercase">Nouveau jeu</div>
    <h2 style="margin:7px 0 9px;font-size:26px;letter-spacing:-.03em;line-height:1.15;color:white">Tu as testé le Coutelas ?</h2>
    <p style="font-size:16px;line-height:1.5;margin:0 0 14px;color:#e5e5e5">Clique sur le coutelas encadré en jaune pour jouer.</p>
    <a href="${escape(arcade)}" style="display:block;color:${yellow};border:1px solid #38342a;border-radius:10px;padding:4px">
      <img src="${escape(origin)}/emails/coutelas.png" width="478" alt="Jouer au Coutelas sur BÈT a milpat" style="display:block;width:100%;max-width:478px;height:auto;border:0">
    </a>
    <p style="font-size:16px;line-height:1.5;margin:16px 0 8px;color:#e5e5e5">${podium}</p>
    <a href="${escape(board)}" style="display:inline-block;font-size:15px;line-height:24px;font-weight:bold;color:${yellow};text-decoration:underline">Voir le classement du Coutelas →</a>
  </td></tr>`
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
      <tr><td align="center" colspan="3" style="padding:1px 12px 17px;font-size:13px;line-height:20px;font-weight:bold">${ticket.note}</td></tr>
    </table>
  </td></tr>`
}

export function emailHtml(message: AppearanceEmail, origin: string, unsubscribeUrl: string) {
  const { intro,pot,ticket,play,arcade,board } = copy(message,origin)
  const preheader = ticket ? `Ton pari est gagnant ! Tu as reçu ${ticket.value} Zikak, mise comprise.` : pot
  return `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark"><title>${escape(subject)}</title>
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
    <td align="right" style="font-size:10px;font-weight:bold;letter-spacing:1.4px;text-transform:uppercase;color:${muted};padding-left:12px">Nouvelle manche</td></tr>
  </table>
</td></tr>
<tr><td style="padding-top:28px;word-break:break-word;overflow-wrap:anywhere">
  <h1 class="headline" style="margin:0;font:800 44px/1.06 ${font};letter-spacing:-.045em;color:white">Il est revenu.</h1>
  <p style="font-size:17px;line-height:1.5;margin:13px 0 0;color:#e5e5e5">${escape(intro)}</p>
</td></tr>
${ticket ? receipt(ticket) : ''}
<tr><td style="padding-top:19px">
  <p style="font-size:17px;line-height:1.5;margin:0 0 18px;color:#e5e5e5">La nouvelle manche démarre avec <strong style="color:#fff">${message.startingPot}&nbsp;Zikak</strong>. À ton avis, quand est-ce que je le recroise ?</p>
  <a class="action" href="${escape(play)}" style="display:inline-block;background:${yellow};border-radius:6px;padding:14px 22px;text-decoration:none;color:#000;font-size:16px;line-height:20px;font-weight:bold">Choisir ma date &nbsp; →</a>
</td></tr>
${message.game === 'coutelas' ? newGame(origin,arcade,board) : ''}
<tr><td style="padding:24px 0 22px;color:#fff;font-size:16px;line-height:22px">À bientôt,<br><strong>${PUBLIC_NAME}</strong></td></tr>
<tr><td style="border-top:1px solid #38342a;padding-top:18px;color:${muted};font-size:13px;line-height:1.6">
  Points de jeu gratuits, sans argent réel.<br>${signature}<br>
  <a href="${escape(unsubscribeUrl)}" style="color:${muted};text-decoration:underline">Me désinscrire de ces emails</a>
</td></tr>
</table></td></tr></table></td></tr></table></body></html>`
}
