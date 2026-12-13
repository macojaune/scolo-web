import { useState } from 'react'
import { api } from '~/utils/api'
import styles from './Emails.module.css'

export default function EmailAnnouncements() {
  const [open,setOpen] = useState(false)
  const [winner,setWinner] = useState(true)
  const stats = api.mail.stats.useQuery(undefined, { refetchInterval:30000 })
  const preview = api.mail.preview.useQuery({ winner }, { enabled:open })
  const info = stats.data
  return (
    <section className="admin-panel" aria-labelledby="email-admin-title">
      <h2 id="email-admin-title">Email de nouvelle apparition</h2>
      {info ? <>
        <p>{info.players} inscrits · {info.subscribers} abonné{info.subscribers > 1 ? 's' : ''}</p>
        <p className="admin-muted">{info.enabled
          ? `${info.pending} en attente · ${info.accepted} acceptés par Brevo · ${info.check} en cours ou à vérifier`
          : 'Envoi désactivé. L’aperçu reste disponible.'}</p>
      </> : stats.isError ? <p role="alert">Statistiques indisponibles.</p> : <p>Chargement…</p>}
      <details className={styles.compose} onToggle={event => setOpen(event.currentTarget.open)}>
        <summary>Voir le prochain email</summary>
        <p>Un email par abonné quand tu règles la manche. Les montants et la date de cet exemple sont fictifs.</p>
        <div className="admin-actions">
          {[true,false].map(won => <button key={String(won)} type="button" className={winner === won ? 'button button-primary' : 'button'}
            aria-pressed={winner === won} onClick={() => setWinner(won)}>{won ? 'Avec gain' : 'Sans gain'}</button>)}
        </div>
        {preview.data ? <div className={styles.preview}>
          <h3>{preview.data.subject}</h3>
          <iframe title="Aperçu de l’email" sandbox="" srcDoc={preview.data.html} />
          <details><summary>Version texte</summary><p>{preview.data.text}</p></details>
        </div> : preview.isError ? <p role="alert">Aperçu indisponible.</p> : <p role="status">Chargement…</p>}
      </details>
    </section>
  )
}
