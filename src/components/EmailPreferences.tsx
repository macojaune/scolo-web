import Link from 'next/link'
import { PUBLIC_NAME } from '~/utils/brand'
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
  return (
    <section id="emails" className={styles.preferences} aria-labelledby="email-heading">
      <h2 id="email-heading">Tes emails de jeu</h2>
      {preferences.data ? (
        <label className={styles.choice}>
          <input type="checkbox" checked={preferences.data.appearances} disabled={change.isPending}
            onChange={event => change.mutate({ viewerId, appearances:event.currentTarget.checked })} />
          <span><strong>Me prévenir à chaque apparition</strong>
            <small>Un seul email de {PUBLIC_NAME} sur ton adresse principale avec la nouvelle manche, tes gains éventuels et les nouveaux jeux à tester.</small>
          </span>
        </label>
      ) : preferences.isError ? (
        <button type="button" className="button" onClick={() => void preferences.refetch()}>Recharger mes préférences</button>
      ) : <p role="status">Chargement…</p>}
      <p>Tu peux te désinscrire quand tu veux. <Link href="/confidentialite#emails">Confidentialité</Link></p>
      <div role="status" className={styles.status}>
        {change.isPending ? 'Enregistrement…' : change.isSuccess ? 'Choix enregistré.' : null}
        {change.error && (change.error.data?.code === 'BAD_REQUEST' ? change.error.message : 'Enregistrement impossible. Vérifie ton choix ou réessaie.')}
      </div>
    </section>
  )
}
