import { useEffect, useId, useRef } from 'react'
import { ArrowRight } from 'lucide-react'
import type { Prediction } from '~/server/game/types'
import {
  formatDate,
  formatPoints,
  GAME_TIMEZONE,
  localInput,
} from '~/utils/game-format'

type Props = {
  predictions: Prediction[]
  committed: number
  roundId: string
  onSelectDate: (date: string) => void
}

const statuses = {
  active: 'En jeu',
  won: 'Gagné',
  lost: 'Perdu',
  refunded: 'Remboursé',
}
const dateParts = new Intl.DateTimeFormat('fr-FR', {
  timeZone: GAME_TIMEZONE,
  day: 'numeric',
  month: 'long',
  year: 'numeric',
})
const MAX_TILES = 5

export default function PersonalTickets({
  predictions,
  committed,
  roundId,
  onSelectDate,
}: Props) {
  const titleId = useId()
  const historyTitleId = useId()
  const track = useRef<HTMLUListElement>(null)
  const history = useRef<HTMLDialogElement>(null)
  const sortedPredictions = [...predictions].sort(
    (a, b) =>
      Date.parse(a.predictedAt) - Date.parse(b.predictedAt) ||
      Date.parse(a.createdAt) - Date.parse(b.createdAt) ||
      a.id.localeCompare(b.id)
  )
  const isActive = (ticket: Prediction) =>
    ticket.status === 'active' && ticket.roundId === roundId
  const visibleIds = sortedPredictions.length > MAX_TILES
    ? new Set([
        ...sortedPredictions.filter((ticket) => !isActive(ticket)),
        ...sortedPredictions.filter(isActive),
      ].slice(-(MAX_TILES - 1)).map((ticket) => ticket.id))
    : null
  const visibleTickets = visibleIds
    ? sortedPredictions.filter((ticket) => visibleIds.has(ticket.id))
    : sortedPredictions
  const otherTickets = visibleIds
    ? sortedPredictions.filter((ticket) => !visibleIds.has(ticket.id))
    : []
  const otherActiveCount = otherTickets.filter(isActive).length
  const historyLabel = otherActiveCount ? 'Autres paris' : 'Anciens paris'
  const tileCount = visibleTickets.length + (otherTickets.length > 0 ? 1 : 0)

  useEffect(() => {
    const row = track.current
    if (!row) return
    const showRecentTickets = () => { row.scrollLeft = row.scrollWidth }
    showRecentTickets()
    const observer = new ResizeObserver(showRecentTickets)
    observer.observe(row)
    return () => observer.disconnect()
  }, [tileCount])

  function selectTicket(ticket: Prediction) {
    onSelectDate(localInput(new Date(ticket.predictedAt)).slice(0, 10))
  }

  return (
    <section
      className="tickets-region"
      id="mes-paris"
      aria-labelledby={titleId}
    >
      <div className="lottery-heading">
        <h3 id={titleId}>Tes paris</h3>
        <span>{formatPoints(committed)} Zikak en jeu</span>
      </div>
      {predictions.length === 0 ? (
        <p className="lottery-empty">
          Tu n&apos;as pas encore parié. Choisis une date dans le calendrier.
        </p>
      ) : (
        <ul ref={track} className="lottery-grid">
          {otherTickets.length > 0 && (
            <li>
              <button
                type="button"
                className="lottery-ticket lottery-summary"
                aria-haspopup="dialog"
                onClick={() => history.current?.showModal()}
              >
                <strong className="lottery-day">+{formatPoints(otherTickets.length)}</strong>
                <span className="lottery-month">{historyLabel.toLowerCase()}</span>
                {otherActiveCount > 0 && (
                  <span className="lottery-status">{formatPoints(otherActiveCount)} en jeu</span>
                )}
                <span className="lottery-history-action">
                  Voir l’historique <ArrowRight size={13} aria-hidden="true" />
                </span>
              </button>
            </li>
          )}
          {visibleTickets.map((ticket) => {
            const parts = dateParts.formatToParts(new Date(ticket.predictedAt))
            const day = parts.find((part) => part.type === 'day')!.value
            const month = parts.find((part) => part.type === 'month')!.value
            const year = parts.find((part) => part.type === 'year')!.value
            const active = isActive(ticket)
            const dateLabel = formatDate(ticket.predictedAt, {
              year: 'numeric',
            })
            const description = `${dateLabel}, ${formatPoints(ticket.stake)} Zikak misés, ${statuses[ticket.status]}`
            const classes = ['lottery-ticket', `lottery-${ticket.status}`].join(
              ' '
            )
            const content = (
              <>
                <time className="lottery-date" dateTime={ticket.predictedAt}>
                  <strong className="lottery-day">{day}</strong>
                  <span className="lottery-month">
                    {month} {year}
                  </span>
                </time>
                <span className="lottery-stake">
                  <strong>{formatPoints(ticket.stake)} Zikak</strong>
                  <span>misés</span>
                </span>
                <span className="lottery-status">
                  {statuses[ticket.status]}
                </span>
                {ticket.status !== 'active' && (
                  <span className="lottery-payout">
                    {formatPoints(ticket.payout)} Zikak reçus
                  </span>
                )}
              </>
            )

            return (
              <li key={ticket.id}>
                {active ? (
                  <button
                    type="button"
                    className={classes}
                    aria-label={`${description}. Voir cette date dans le calendrier.`}
                    onClick={() => selectTicket(ticket)}
                  >
                    {content}
                  </button>
                ) : (
                  <article className={classes} aria-label={description}>
                    {content}
                  </article>
                )}
              </li>
            )
          })}
        </ul>
      )}
      {otherTickets.length > 0 && (
        <dialog ref={history} className="lottery-history" aria-labelledby={historyTitleId}>
          <div className="lottery-history-heading">
            <h4 id={historyTitleId}>{historyLabel}</h4>
            <form method="dialog">
              <button type="submit" className="lottery-history-close">Fermer</button>
            </form>
          </div>
          <ul className="lottery-history-list">
            {otherTickets.map((ticket) => {
              const date = formatDate(ticket.predictedAt, { year: 'numeric' })
              const time = <time dateTime={ticket.predictedAt}>{date}</time>
              return (
                <li key={ticket.id}>
                  {isActive(ticket) ? (
                    <button
                      type="button"
                      className="lottery-history-date"
                      aria-label={`${date}. Voir cette date dans le calendrier.`}
                      onClick={() => {
                        history.current?.close()
                        selectTicket(ticket)
                      }}
                    >
                      {time}
                    </button>
                  ) : time}
                  <span>{formatPoints(ticket.stake)} Zikak misés</span>
                  <span>
                    <strong>{statuses[ticket.status]}</strong>
                    {ticket.status !== 'active' && (
                      <small>{formatPoints(ticket.payout)} Zikak reçus</small>
                    )}
                  </span>
                </li>
              )
            })}
          </ul>
        </dialog>
      )}
      <style jsx>{`
        .lottery-heading {
          display: flex;
          align-items: baseline;
          justify-content: space-between;
          flex-wrap: wrap;
          gap: 8px 16px;
          margin-bottom: 18px;
        }
        .lottery-heading > span {
          color: #bcbcbc;
          font-size: 0.8rem;
          font-variant-numeric: tabular-nums;
        }
        .lottery-empty {
          color: #bcbcbc;
          font-size: 0.85rem;
        }
        .lottery-grid {
          display: grid;
          grid-auto-flow: column;
          grid-auto-columns: clamp(132px, 18%, 152px);
          align-items: stretch;
          gap: 12px;
          list-style: none;
          margin: 0;
          padding: 0 0 6px;
          overflow-x: auto;
          scrollbar-color: #38342a transparent;
        }
        .lottery-grid > li {
          min-width: 0;
        }
        .lottery-ticket {
          display: flex;
          flex-direction: column;
          align-items: center;
          width: 100%;
          height: 100%;
          min-height: 184px;
          padding: 15px 12px 13px;
          border: 1px solid #fff;
          border-radius: 6px;
          color: #000;
          background: #fff;
          text-align: center;
          font: inherit;
          font-variant-numeric: tabular-nums;
          overflow-wrap: anywhere;
        }
        button.lottery-ticket {
          border-color: #facc15;
        }
        button.lottery-ticket:hover {
          background: #facc15;
        }
        button.lottery-ticket:focus-visible {
          outline: 3px solid #f59e0b;
          outline-offset: -4px;
        }
        .lottery-date {
          display: grid;
          gap: 3px;
          width: 100%;
        }
        .lottery-day {
          font-size: 2.35rem;
          font-weight: 700;
          line-height: 1;
          letter-spacing: -0.03em;
        }
        .lottery-month {
          font-size: 0.75rem;
          line-height: 1.4;
        }
        .lottery-stake {
          display: flex;
          flex-wrap: wrap;
          align-items: baseline;
          justify-content: center;
          gap: 3px 5px;
          width: 100%;
          margin-top: 13px;
          padding-top: 11px;
          border-top: 1px dashed #8b8b8b;
          line-height: 1.4;
        }
        .lottery-stake strong {
          font-size: 0.85rem;
          font-weight: 650;
        }
        .lottery-stake > span {
          font-size: 0.65rem;
        }
        .lottery-status {
          margin-top: 10px;
          font-size: 0.75rem;
          font-weight: 650;
          line-height: 1.3;
        }
        .lottery-payout {
          margin-top: 5px;
          font-size: 0.67rem;
          line-height: 1.4;
        }
        .lottery-won {
          background: #facc15;
          border-color: #facc15;
        }
        .lottery-lost {
          color: #bcbcbc;
          background: #141414;
          border-color: #38342a;
        }
        .lottery-refunded {
          background: #000;
          color: #fff;
          border-color: #f59e0b;
        }
        .lottery-refunded .lottery-status {
          color: #f59e0b;
        }
        button.lottery-summary {
          color: #bcbcbc;
          background: #141414;
          border: 1px dashed #38342a;
        }
        button.lottery-summary:hover {
          background: color-mix(in srgb, #facc15 8%, #141414);
          border-color: #facc15;
        }
        .lottery-summary .lottery-day,
        .lottery-history-action {
          color: #facc15;
        }
        .lottery-history-action {
          display: flex;
          justify-content: center;
          align-items: center;
          gap: 4px;
          margin-top: auto;
          padding-top: 12px;
          font-size: 0.67rem;
          font-weight: 650;
        }
        .lottery-history {
          width: min(460px, calc(100% - 24px));
          max-height: min(560px, calc(100% - 24px));
          padding: 16px;
          border: 1px solid #38342a;
          border-radius: 12px;
          background: #141414;
          color: #fff;
        }
        .lottery-history::backdrop {
          background: rgb(0 0 0 / 75%);
        }
        .lottery-history-heading {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          margin-bottom: 8px;
        }
        .lottery-history-heading h4 {
          margin: 0;
        }
        .lottery-history-close {
          min-height: 36px;
          padding: 0 10px;
          border: 1px solid #38342a;
          border-radius: 6px;
          font: inherit;
        }
        .lottery-history-list {
          margin: 0;
          padding: 0;
          list-style: none;
        }
        .lottery-history-list > li {
          display: grid;
          grid-template-columns: minmax(0, 1fr) minmax(0, 0.8fr) minmax(0, 0.85fr);
          align-items: center;
          gap: 8px;
          padding: 8px 0;
          border-top: 1px solid #38342a;
          color: #bcbcbc;
          font-size: 0.88rem;
        }
        .lottery-history-list :is(time, strong) {
          color: #fff;
        }
        .lottery-history-list small {
          display: block;
        }
        .lottery-history-date {
          min-height: 40px;
          justify-self: start;
          text-align: left;
          text-decoration: underline;
          text-underline-offset: 2px;
          font: inherit;
        }
        @media (max-width: 560px) {
          .lottery-grid {
            gap: 10px;
          }
          .lottery-ticket {
            min-height: 178px;
            padding-inline: 10px;
          }
        }
      `}</style>
    </section>
  )
}
