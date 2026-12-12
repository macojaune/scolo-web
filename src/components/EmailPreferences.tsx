import Link from 'next/link'
import { api } from '~/utils/api'
import styles from './Emails.module.css'

export default function EmailPreferences({ viewerId }: { viewerId: string }) {
  const utils = api.useUtils()
  const preferences = api.mail.preferences.useQuery({ viewerId })
  const change = api.mail.change.useMutation({
    onMutate: () => utils.mail.preferences.cancel({ viewerId }),
    onSuccess: data => utils.mail.preferences.setData({ viewerId }, data),
    onError: () => { void preferences.refetch() },
  })
  const options = [
    ['wins', 'Mes gains', 'Un email quand un ou plusieurs de tes pronostics gagnent.'],
    ['news', 'Rappels et nouveautés', 'Un rappel 24 h après le début d’une manche si tu n’as pas parié, et les nouveautés du jeu. Deux emails maximum sur 30 jours, espacés d’au moins 7 jours.'],
  ] as const

  return (
    <section id="emails" className={styles.preferences} aria-labelledby="email-heading">
      <h2 id="email-heading">Tes emails de jeu</h2>
      <p>Choisis ce que tu veux recevoir de Marvin sur ton adresse principale. Tu peux te désinscrire à tout moment. <Link href="/confidentialite#emails">Confidentialité</Link></p>
      {preferences.data ? options.map(([category, title, detail]) => (
        <label key={category} className={styles.choice}>
          <input type="checkbox" checked={preferences.data[category]} disabled={change.isPending}
            onChange={event => change.mutate({ viewerId, category, enabled: event.currentTarget.checked })} />
          <span><strong>{title}</strong><small>{detail}</small></span>
        </label>
      )) : preferences.isError ? (
        <button type="button" className="button" onClick={() => void preferences.refetch()}>Recharger mes préférences</button>
      ) : <p role="status">Chargement…</p>}
      <div role="status" className={styles.status}>
        {change.isPending ? 'Enregistrement…' : change.isSuccess ? 'Choix enregistré.' : null}
        {change.error && (change.error.data?.code === 'BAD_REQUEST' ? change.error.message : 'Enregistrement impossible. Vérifie ton choix ou réessaie.')}
      </div>
    </section>
  )
}
