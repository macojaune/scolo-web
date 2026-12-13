import { useState } from 'react'
import { api } from '~/utils/api'
import styles from './Emails.module.css'

export default function EmailAnnouncements() {
  const [subject, setSubject] = useState('')
  const [body, setBody] = useState('')
  const stats = api.mail.stats.useQuery(undefined, { refetchInterval: 30000 })
  const preview = api.mail.preview.useMutation()
  const send = api.mail.announce.useMutation({
    onSuccess: () => {
      preview.reset()
      setSubject('')
      setBody('')
      void stats.refetch()
    },
    onError: () => { preview.reset(); void stats.refetch() },
  })
  const busy = preview.isPending || send.isPending
  const info = stats.data
  function reset() { preview.reset(); send.reset() }
  return (
    <section className="admin-panel" aria-labelledby="email-admin-title">
      <h2 id="email-admin-title">Emails aux joueurs</h2>
      {info ? <>
        <p>{info.players} inscrits · {info.wins} abonnements aux gains · {info.news} aux rappels et nouveautés</p>
        <p className="admin-muted">{info.enabled
          ? `${info.pending} en attente · ${info.accepted} acceptés par Brevo · ${info.check} en cours ou à vérifier`
          : 'Envoi désactivé. Tu peux préparer et prévisualiser une annonce.'}</p>
      </> : stats.isError ? <p role="alert">Statistiques indisponibles.</p> : <p>Chargement…</p>}
      <details className={styles.compose}>
        <summary>Préparer une annonce</summary>
        <p>Seuls les abonnés aux nouveautés sont concernés. Les rappels et les annonces sont limités ensemble à deux emails sur 30 jours, espacés de 7 jours.</p>
        <form className="admin-form" onSubmit={event => {
          event.preventDefault()
          if (!busy && !preview.data) preview.mutate({ subject, body })
        }}>
          <div className="admin-field">
            <label htmlFor="announcement-subject">Objet</label>
            <input id="announcement-subject" value={subject} disabled={busy} minLength={3} maxLength={100} required
              onChange={event => { setSubject(event.currentTarget.value); reset() }} />
          </div>
          <div className="admin-field">
            <label htmlFor="announcement-body">Message</label>
            <textarea id="announcement-body" value={body} rows={5} disabled={busy} minLength={5} maxLength={1500} required
              onChange={event => { setBody(event.currentTarget.value); reset() }} />
            <small>Le lien du jeu, la signature et la désinscription sont ajoutés automatiquement.</small>
          </div>
          {!preview.data && <button className="button" type="submit" disabled={busy || subject.trim().length < 3 || body.trim().length < 5}>
            {preview.isPending ? 'Préparation…' : 'Voir l’aperçu et le nombre de destinataires'}
          </button>}
        </form>
        {preview.data && <div className={styles.preview}>
          <h3>Aperçu de l’email</h3>
          <strong>{preview.data.subject}</strong>
          <iframe title="Aperçu HTML de l’annonce" sandbox="" srcDoc={preview.data.html} tabIndex={-1} />
          <details><summary>Version texte</summary><p>{preview.data.text}</p></details>
          <div className="admin-actions">
            {preview.data.count ? <button className="button button-primary" type="button" disabled={!info?.enabled || busy}
              onClick={() => send.mutate({ subject, body, revision: preview.data!.revision })}>
              {send.isPending ? 'Enregistrement…' : `Confirmer l’envoi à ${preview.data.count} abonné${preview.data.count > 1 ? 's' : ''}`}
            </button> : <p>Aucun abonné éligible pour le moment.</p>}
            <button type="button" className="button" disabled={busy} onClick={reset}>Fermer l’aperçu</button>
          </div>
        </div>}
        {preview.error && <p role="alert">Aperçu indisponible. Vérifie le texte puis réessaie.</p>}
        {send.error && <p role="alert">{send.error.data?.code === 'CONFLICT' ? send.error.message : 'Envoi non confirmé. Vérifie la file avant de réessayer.'}</p>}
        {send.data && <p role="status">{send.data.count} email{send.data.count > 1 ? 's' : ''} en attente de vérification et d’envoi.</p>}
      </details>
    </section>
  )
}
