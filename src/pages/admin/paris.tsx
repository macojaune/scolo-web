import Head from 'next/head'
import Link from 'next/link'
import { useState } from 'react'
import AdminAccess from '~/components/AdminAccess'
import { api, type RouterOutputs } from '~/utils/api'
import {
  formatDate,
  formatInstant,
  formatPoints,
  formatTime,
} from '~/utils/game-format'
import styles from './paris.module.css'

type History = RouterOutputs['app']['betHistory']
type Player = History['players'][number]
const playerPageSize = 10
const sorts = {
  latest: 'Dernière mise',
  winnings: 'Zikak remportés',
  staked: 'Zikak misés',
  bets: 'Nombre de paris',
  net: 'Résultat net',
}
const outcomes = {
  active: 'En cours',
  won: 'Gagné',
  lost: 'Perdu',
  refunded: 'Remboursé',
}
const day = (date: string) =>
  formatDate(date, { month: 'short', year: 'numeric' })
const instant = (date: string) => day(date) + ' à ' + formatTime(date)
const signed = (amount: number) =>
  (amount > 0 ? '+' : '') + formatPoints(amount)

export default function BetHistoryPage() {
  return (
    <div className="scolo-app">
      <Head>
        <title>Suivi des paris · BÈT a milpat</title>
        <meta name="robots" content="noindex, nofollow" />
      </Head>
      <main className={`page-shell ${styles.dashboard}`}>
        <nav aria-label="Administration">
          <Link className="button" href="/admin">
            Administration
          </Link>
          <Link className="button" href="/">
            Retour au jeu
          </Link>
        </nav>
        <h1>Suivi des paris</h1>
        <AdminAccess>
          {(viewerId) => <Dashboard viewerId={viewerId} />}
        </AdminAccess>
      </main>
    </div>
  )
}

function Dashboard({ viewerId }: { viewerId: string }) {
  const [roundId, setRoundId] = useState('')
  const [playerId, setPlayerId] = useState<string>()
  const [page, setPage] = useState(1)
  const [listPage, setListPage] = useState(1)
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState<keyof typeof sorts>('latest')
  const history = api.app.betHistory.useQuery(
    { viewerId, roundId: roundId || undefined, playerId, page },
    {
      refetchInterval: 30000,
      gcTime: 0,
      placeholderData: (previous) => previous,
    }
  )
  function expand(id?: string) {
    setPlayerId(id)
    setPage(1)
  }
  function resetList() {
    setListPage(1)
    expand()
  }

  if (history.error)
    return (
      <div role="alert">
        <p>{history.error.message}</p>
        <button className="button" onClick={() => void history.refetch()}>
          Réessayer
        </button>
      </div>
    )
  if (!history.data) return <p role="status">Chargement des paris…</p>
  const data = history.data
  const selected = data.rounds.find((round) =>
    roundId === 'current' ? round.open : round.id === roundId
  )
  const names = new Set<string>()
  const duplicates = new Set<string>()
  for (const player of data.players) {
    if (names.has(player.name)) duplicates.add(player.name)
    names.add(player.name)
  }
  function label(player: Player) {
    return player.name === 'Un joueur' || duplicates.has(player.name)
      ? player.name + ' · ' + player.id.slice(-6)
      : player.name
  }
  const matches = data.players.filter((player) =>
    label(player).toLowerCase().includes(search.trim().toLowerCase())
  )
  if (sort !== 'latest') matches.sort((a, b) => b[sort] - a[sort])
  const pages = Math.ceil(matches.length / playerPageSize)
  const current = Math.min(listPage, pages)
  const visible = matches.slice(
    (current - 1) * playerPageSize,
    current * playerPageSize
  )
  const changingRound = (data.roundId ?? '') !== roundId
  return (
    <>
      {data.environment !== 'prod' && (
        <p className="sandbox-note">
          {data.environment === 'dev'
            ? 'Environnement DEV'
            : 'Bac à sable local'}{' '}
          · Zikak de test
        </p>
      )}
      <div className={`${styles.toolbar} ${styles.period}`}>
        <label>
          Manche
          <select
            value={roundId}
            onChange={(event) => {
              setRoundId(event.target.value)
              resetList()
            }}
          >
            <option value="">Tout l’historique</option>
            <option value="current">Manche en cours</option>
            {data.rounds.map(
              (round) =>
                !round.open && (
                  <option key={round.id} value={round.id}>
                    {instant(round.observedAt ?? round.openedAt)}
                  </option>
                )
            )}
          </select>
        </label>
        <div className={styles.refresh}>
          <span>
            {history.isFetching
              ? 'Actualisation…'
              : 'Actualisation toutes les 30 s'}
          </span>
          <button
            className="button"
            title="Actualisation automatique toutes les 30 secondes"
            disabled={history.isFetching}
            onClick={() => void history.refetch()}
          >
            Actualiser
          </button>
        </div>
      </div>
      {changingRound ? (
        <p role="status">Chargement de la manche…</p>
      ) : (
        <>
          <Summary data={data} round={selected} />
          {data.players.length === 0 ? (
            <p>
              Aucun pari enregistré{' '}
              {selected ? 'sur cette manche' : 'pour le moment'}.
            </p>
          ) : (
            <section aria-label="Joueurs">
              <div className={styles.toolbar}>
                <h2>Joueurs</h2>
                <label>
                  Rechercher
                  <input
                    type="search"
                    placeholder="Nom du joueur"
                    value={search}
                    onChange={(event) => {
                      setSearch(event.target.value)
                      resetList()
                    }}
                  />
                </label>
                <label>
                  Trier par
                  <select
                    value={sort}
                    onChange={(event) => {
                      setSort(event.target.value as keyof typeof sorts)
                      resetList()
                    }}
                  >
                    {Object.entries(sorts).map(([key, title]) => (
                      <option key={key} value={key}>
                        {title}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {matches.length === 0 ? (
                <p role="status">Aucun joueur trouvé. Essaie un autre nom.</p>
              ) : (
                <>
                  <p className={styles.note}>
                    Sélectionne un joueur pour voir ses paris.
                  </p>
                  <div aria-hidden className={styles.columns}>
                    <span>Joueur et dernière mise</span>
                    <span>Paris</span>
                    <span>Gagnés</span>
                    <span>Misés</span>
                    <span>En jeu</span>
                    <span>Remportés</span>
                    <span>Net</span>
                  </div>
                  <ul>
                    {visible.map((player) => {
                      const open = playerId === player.id
                      return (
                        <li key={player.id} className={styles.player}>
                          <button
                            className={styles.row}
                            aria-expanded={open}
                            onClick={() => expand(open ? undefined : player.id)}
                          >
                            <span className={styles.identity}>
                              <strong>{label(player)}</strong>
                              <small>{instant(player.latest)}</small>
                            </span>
                            <span>
                              <small>Paris</small>
                              {formatPoints(player.bets)}
                            </span>
                            <span>
                              <small>Gagnés</small>
                              {formatPoints(player.won)}
                            </span>
                            <span>
                              <small>Misés</small>
                              {formatPoints(player.staked)}
                            </span>
                            <span>
                              <small>En jeu</small>
                              {formatPoints(player.pending)}
                            </span>
                            <span className={styles.gains}>
                              <small>Remportés</small>
                              {formatPoints(player.winnings)}
                            </span>
                            <span className={styles.net}>
                              <small>Net</small>
                              {player.active > 0 && !player.won && !player.lost
                                ? 'En attente'
                                : signed(player.net)}
                            </span>
                          </button>
                          {open &&
                            (history.isPlaceholderData ? (
                              <p role="status">Chargement des paris…</p>
                            ) : (
                              <Tickets
                                data={data}
                                player={player}
                                setPage={setPage}
                              />
                            ))}
                        </li>
                      )
                    })}
                  </ul>
                  <Pagination
                    page={current}
                    pages={pages}
                    label="Joueurs"
                    change={(value) => {
                      setListPage(value)
                      expand()
                    }}
                  />
                  <p className={styles.note}>
                    Les gains incluent la mise gagnante. Le net correspond aux
                    gains moins les mises des paris gagnés ou perdus. Il exclut
                    les bonus de jeu.
                  </p>
                </>
              )}
            </section>
          )}
        </>
      )}
    </>
  )
}

function Summary({
  data,
  round,
}: {
  data: History
  round?: History['rounds'][number]
}) {
  const { totals } = data
  return (
    <section className={styles.summary} aria-label="Bilan des paris">
      <dl>
        <div>
          <dt>Joueurs</dt>
          <dd>{formatPoints(data.players.length)}</dd>
        </div>
        <div>
          <dt>Paris</dt>
          <dd>{formatPoints(totals.bets)}</dd>
        </div>
        <div>
          <dt>Zikak misés</dt>
          <dd>{formatPoints(totals.staked)}</dd>
        </div>
        <div>
          <dt>Remportés</dt>
          <dd className={styles.gains}>{formatPoints(totals.winnings)}</dd>
        </div>
        <div>
          <dt>En jeu</dt>
          <dd>{formatPoints(totals.pending)}</dd>
        </div>
        <div>
          <dt>Remboursés</dt>
          <dd>{formatPoints(totals.refunds)}</dd>
        </div>
      </dl>
      <p>
        {round?.open
          ? `Ouverte le ${formatInstant(round.openedAt)} · ${formatPoints(round.startingPot)} Zikak de départ`
          : round?.observedAt
            ? `Apparition le ${formatInstant(round.observedAt)} · ${formatPoints(round.distributed)} Zikak de départ distribués`
            : `${data.rounds.length} manche${data.rounds.length > 1 ? 's' : ''} · ${totals.won} pari${totals.won > 1 ? 's gagnés' : ' gagné'} · ${totals.active} en cours`}{' '}
        · Montants en Zikak · Heure de Guadeloupe
      </p>
    </section>
  )
}

function Tickets({
  data,
  player,
  setPage,
}: {
  data: History
  player: Player
  setPage: (value: number) => void
}) {
  return (
    <div className={styles.detail}>
      <p>
        {player.rounds} manche{player.rounds > 1 && 's'} · {player.active} en
        cours · {player.lost} perdu{player.lost > 1 && 's'} · {player.refunded}{' '}
        remboursé{player.refunded > 1 && 's'} ({formatPoints(player.refunds)}{' '}
        Zikak)
      </p>
      <ul>
        {data.tickets.map((ticket) => {
          const round = data.rounds.find((item) => item.id === ticket.roundId)
          return (
            <li key={ticket.id}>
              <span>
                <strong>Pronostic du {day(ticket.predictedAt)}</strong>
                <small>Pari du {instant(ticket.createdAt)}</small>
              </span>
              <span>
                Mise de {formatPoints(ticket.stake)} Zikak
                {round?.observedAt && (
                  <small>Apparition du {instant(round.observedAt)}</small>
                )}
              </span>
              <strong
                className={ticket.status === 'won' ? styles.gains : undefined}
              >
                {outcomes[ticket.status]}
                {ticket.payout > 0 && ` · ${formatPoints(ticket.payout)} Zikak`}
              </strong>
            </li>
          )
        })}
      </ul>
      <Pagination
        page={data.page}
        pages={data.pages}
        label="Paris du joueur"
        change={setPage}
      />
    </div>
  )
}

function Pagination({
  page,
  pages,
  label,
  change,
}: {
  page: number
  pages: number
  label: string
  change: (value: number) => void
}) {
  if (pages <= 1) return null
  return (
    <nav className={styles.pagination} aria-label={label}>
      <button
        className="button"
        disabled={page === 1}
        onClick={() => change(page - 1)}
      >
        Précédent
      </button>
      <span aria-live="polite">
        {page} sur {pages}
      </span>
      <button
        className="button"
        disabled={page === pages}
        onClick={() => change(page + 1)}
      >
        Suivant
      </button>
    </nav>
  )
}
