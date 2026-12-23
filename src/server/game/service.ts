import { campaignGames, visibleTool } from '../arcade/unlocks'
import { queueResults } from '../mail/outbox'
import { databaseWrite } from '../db/write'
import { randomUUID } from 'node:crypto'
import type { Client, InArgs, Row, Transaction } from '@libsql/client'
import { GAME_SCHEMA_VERSION, migrateLocalDatabase } from '../db/local-migrations'
import { enqueueAppearanceTweet } from '../social/tweet-outbox'
import { enqueueParticipationTweet } from '../social/participation-tweets'
import { enqueuePointJobs } from '../zikak/jobs'
import { STARTING_POT } from '../../game/starting-pot'
import { calculateReplayBonuses, calculateSettlement, gameDayStart, safeTotal, type SettlementTicket } from './settlement'
import { ensurePlayerInTransaction } from './player'
import {
  GameError,
  type Appearance,
  type ApplicationEnvironment,
  type HistoricalAppearanceInput,
  type WalletMode,
  type PlacePredictionInput,
  type PlayerGame,
  type PlayerInput,
  type Prediction,
  type PredictionStatus,
  type PublicGame,
  type SettlementInput,
  type SettlementResult,
} from './types'

interface ClockOptions { now?: () => Date; id?: () => string; walletMode?: WalletMode; environment?: ApplicationEnvironment; tweetEnabled?: boolean; emailEnabled?: boolean; zikakApplicationId?: string; /** Starting balance of a new account, 5 by default. */ accountBonus?: number }
type Connection = Pick<Client, 'execute'> | Transaction

function iso(value: unknown) { return new Date(Number(value)).toISOString() }
function inputDate(value: Date, label: string) {
  const instant = value instanceof Date ? value.getTime() : NaN
  if (!Number.isSafeInteger(instant)) throw new GameError('INVALID_INPUT', `${label} invalide.`)
  return instant
}
function textInput(value: string, label: string, maxLength = 200) {
  if (typeof value !== 'string' || !value.trim() || value.length > maxLength) {
    throw new GameError('INVALID_INPUT', `${label} invalide.`)
  }
  return value
}
function prediction(row: Row): Prediction {
  return {
    id: String(row.id), roundId: String(row.round_id), predictedAt: iso(row.predicted_at),
    stake: Number(row.stake), createdAt: iso(row.created_at),
    status: String(row.status) as PredictionStatus, payout: Number(row.payout),
  }
}
async function query(connection: Connection, sql: string, args: InArgs = []): Promise<Row[]> {
  return (await connection.execute({ sql, args })).rows
}

/** Scolo-scoped wallet; authentication and administrator checks belong to the caller. */
export class GameService {
  private readonly clock: () => Date
  private readonly newId: () => string
  private readonly walletMode: WalletMode
  private readonly emailEnabled: boolean
  private readonly tweetEnabled: boolean
  private readonly zikakApplicationId?: string
  private readonly accountBonus?: number
  private readonly environment: ApplicationEnvironment

  constructor(private readonly client: Client, options: ClockOptions = {}) {
    this.clock = options.now ?? (() => new Date())
    this.newId = options.id ?? randomUUID
    this.accountBonus = options.accountBonus
    this.walletMode = options.walletMode ?? 'local'
    this.environment = options.environment ?? (this.walletMode === 'local' ? 'local' : 'prod')
    this.emailEnabled = this.environment === 'prod' && this.walletMode === 'scolo' && options.emailEnabled === true
    this.tweetEnabled = this.environment === 'prod' && this.walletMode === 'scolo' && options.tweetEnabled === true
    const source = this.environment === 'prod' ? /^scolo-prod$/ : /^scolo-dev(?:-[a-z0-9-]+)?$/
    if (options.zikakApplicationId && !source.test(options.zikakApplicationId)) {
      throw new GameError('CONFIGURATION_ERROR', 'La source Zikak ne correspond pas à cet environnement Scolo.')
    }
    this.zikakApplicationId = options.zikakApplicationId
  }

  async initialize() {
    if (this.walletMode === 'local') await migrateLocalDatabase(this.client)
    else {
      const table = await this.client.execute("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'scolo_schema_migrations'")
      const version = table.rows.length
        ? await query(this.client, 'SELECT version FROM scolo_schema_migrations WHERE version = ?', [GAME_SCHEMA_VERSION])
        : []
      if (!version.length) throw new GameError('CONFIGURATION_ERROR', 'La migration du jeu doit être appliquée avant son ouverture.')
    }
    await this.write(async transaction => {
      if (this.zikakApplicationId) {
        const otherSource = await query(transaction, 'SELECT 1 FROM scolo_zikak_batches WHERE application_id <> ? UNION ALL SELECT 1 FROM scolo_zikak_jobs WHERE application_id <> ? LIMIT 1', [this.zikakApplicationId,this.zikakApplicationId])
        if (otherSource.length) throw new GameError('CONFIGURATION_ERROR', 'Cette base est déjà liée à une autre application Zikak DEV.')
      }
      const open = await query(transaction, "SELECT id FROM scolo_rounds WHERE status = 'open'")
      if (!open.length) {
        await transaction.execute({
          sql: "INSERT INTO scolo_rounds (id, opened_at, status, starting_pot) VALUES (?, ?, 'open', ?)",
          args: [this.newId(), this.clock().getTime(), STARTING_POT.amount],
        })
      }
    })
    return this
  }

  private async write<T>(operation: (transaction: Transaction) => Promise<T>): Promise<T> {
    return databaseWrite(this.client, operation)
  }

  private async read<T>(operation: (transaction: Transaction) => Promise<T>): Promise<T> {
    const transaction = await this.client.transaction('read')
    try { return await operation(transaction) } finally { transaction.close() }
  }

  private async ensurePlayerIn(transaction: Transaction, input: PlayerInput, now: number) {
    return ensurePlayerInTransaction(transaction, input, { now, id: this.newId, accountBonus: this.accountBonus })
  }

  private async ledger(transaction: Transaction, playerId: string, amount: number, kind: string, reference: string, now: number) {
    await transaction.execute({
      sql: 'INSERT INTO scolo_wallet_entries (id, player_id, amount, kind, reference, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      args: [this.newId(), playerId, amount, kind, reference, now],
    })
  }

  private async credit(transaction: Transaction, playerId: string, amount: number, kind: string, reference: string, now: number) {
    const wallet = (await query(transaction, 'SELECT balance FROM scolo_wallets WHERE player_id = ?', [playerId]))[0]!
    safeTotal([Number(wallet.balance), amount])
    await transaction.execute({ sql: 'UPDATE scolo_wallets SET balance = balance + ? WHERE player_id = ?', args: [amount, playerId] })
    await this.ledger(transaction, playerId, amount, kind, reference, now)
  }

  async ensurePlayer(input: PlayerInput) {
    return this.write(async transaction => {
      textInput(input.userId, 'Identité')
      const existing = await query(transaction, 'SELECT id FROM scolo_players WHERE clerk_user_id = ?', [input.userId])
      const player = await this.ensurePlayerIn(transaction, input, this.clock().getTime())
      const wallet = (await query(transaction, 'SELECT balance FROM scolo_wallets WHERE player_id = ?', [String(player.id)]))[0]!
      return { id: String(player.id), displayName: String(player.display_name), balance: Number(wallet.balance), created: existing.length === 0 }
    })
  }

  async getPublicGame(): Promise<PublicGame> {
    return this.read(async transaction => {
      const round = (await query(transaction, "SELECT * FROM scolo_rounds WHERE status = 'open'"))[0]
      if (!round) throw new GameError('ROUND_CLOSED', 'Aucune manche ouverte.')
      const tickets = await query(transaction, "SELECT * FROM scolo_predictions WHERE round_id = ? AND status = 'active' ORDER BY predicted_at, created_at, id", [String(round.id)])
      const pot = safeTotal(tickets.map(ticket => Number(ticket.stake)))
      const startingPot = Number(round.starting_pot)
      const grouped = new Map<number, { totalStake: number; predictionCount: number; participants: Set<string> }>()
      for (const ticket of tickets) {
        // Older local fixtures retain their recorded timestamps; only the
        // public grouping changes to the day-only rule.
        const key = gameDayStart(Number(ticket.predicted_at))
        const group = grouped.get(key) ?? { totalStake: 0, predictionCount: 0, participants: new Set<string>() }
        group.totalStake = safeTotal([group.totalStake, Number(ticket.stake)])
        group.predictionCount++
        group.participants.add(String(ticket.player_id))
        grouped.set(key, group)
      }
      const now = this.clock().getTime()
      const history: Appearance[] = (await query(transaction, 'SELECT * FROM "scolo-data" WHERE created_at <= ? ORDER BY created_at DESC, id DESC', [Math.floor(now / 1000)]))
        .map(row => ({ id: Number(row.id), occurredAt: iso(Number(row.created_at) * 1000), tool: String(row.tool ?? 'inconnu') }))
      const settlement = (await query(transaction, 'SELECT * FROM scolo_settlements ORDER BY declared_at DESC, round_id DESC LIMIT 1'))[0]
      const games = campaignGames(history, now)
      for (const row of history) row.tool = visibleTool(row.tool, games)
      const recentResult = settlement ? await this.storedSettlement(transaction, settlement) : null
      if (recentResult) recentResult.tool = visibleTool(recentResult.tool, games)
      return {
        games,
        environment: this.environment, walletMode: this.walletMode, isSimulated: this.environment !== 'prod',
        round: {
          id: String(round.id), openedAt: iso(round.opened_at), pot, startingPot,
          predictionCount: tickets.length,
          participantCount: new Set(tickets.map(ticket => String(ticket.player_id))).size,
          groups: [...grouped].map(([instant, group]) => ({
            predictedAt: iso(instant), totalStake: group.totalStake,
            predictionCount: group.predictionCount, participantCount: group.participants.size,
            odds: pot / group.totalStake,
            oddsWithStartingPot: (pot + startingPot) / group.totalStake,
          })),
        },
        lastAppearance: history[0] ?? null, history,
        recentResult,
      }
    })
  }

  // The committed settlements are the durable event log. Historical additions
  // have no settlement and can never trigger a social post.
  async getSocialRecaps(after: number) {
    const rows = await query(this.client, `
      SELECT s.appearance_id, s.observed_at, s.tool, r.starting_pot,
             COUNT(p.id) AS tickets, COALESCE(SUM(p.payout), 0) AS payout
      FROM scolo_settlements s
      JOIN scolo_rounds r ON r.id = s.next_round_id
      LEFT JOIN scolo_predictions p ON p.round_id = s.round_id AND p.status = 'won'
      WHERE s.appearance_id > ?
      GROUP BY s.appearance_id
      ORDER BY s.appearance_id LIMIT 20`, [after])
    return {
      environment: this.environment, isSimulated: this.environment !== 'prod', walletMode: this.walletMode,
      events: rows.map(row => ({
        id: Number(row.appearance_id), observedAt: iso(row.observed_at), tool: String(row.tool),
        startingPot: Number(row.starting_pot), winners: Number(row.tickets), payout: Number(row.payout),
      })),
    }
  }

  async getBetHistory({ roundId, playerId, page = 1 }: {
    /** Omit for all rounds. "current" follows the open round across settlements. */
    roundId?: string
    playerId?: string
    page?: number
  }) {
    return this.read(async transaction => {
      const rounds = (await query(transaction, `
        SELECT r.id, r.opened_at, r.status, r.starting_pot, s.observed_at, s.starting_pot_distributed
        FROM scolo_rounds r LEFT JOIN scolo_settlements s ON s.round_id = r.id
        ORDER BY r.opened_at DESC, r.id DESC`)).map(row => ({
        id: String(row.id), openedAt: iso(row.opened_at), open: row.status === 'open',
        observedAt: row.observed_at === null ? null : iso(row.observed_at),
        startingPot: Number(row.starting_pot), distributed: Number(row.starting_pot_distributed),
      }))
      const selected = rounds.find(round => roundId === 'current' ? round.open : round.id === roundId)
      if (roundId && !selected) throw new GameError('INVALID_INPUT', 'Manche introuvable.')
      const filter = selected ? 'WHERE b.round_id = ?' : ''
      const args = selected ? [selected.id] : []

      // Refunded tickets also carry a payout. Only wins count as winnings.
      const rows = await query(transaction, `
        SELECT p.id, p.display_name, MAX(b.created_at) AS latest, COUNT(*) AS bets,
               COUNT(DISTINCT b.round_id) AS rounds, SUM(b.stake) AS staked,
               SUM(b.status = 'won') AS won, SUM(b.status = 'lost') AS lost,
               SUM(b.status = 'active') AS active, SUM(b.status = 'refunded') AS refunded,
               SUM(CASE WHEN b.status = 'active' THEN b.stake ELSE 0 END) AS pending,
               SUM(CASE WHEN b.status = 'won' THEN b.payout ELSE 0 END) AS winnings,
               SUM(CASE WHEN b.status = 'refunded' THEN b.payout ELSE 0 END) AS refunds
        FROM scolo_predictions b JOIN scolo_players p ON p.id = b.player_id
        ${filter}
        GROUP BY p.id ORDER BY latest DESC, p.id`, args)
      const players = rows.map(row => {
        const staked = Number(row.staked)
        const pending = Number(row.pending)
        const winnings = Number(row.winnings)
        const refunds = Number(row.refunds)
        return {
          id: String(row.id), name: String(row.display_name), latest: iso(row.latest),
          bets: Number(row.bets), rounds: Number(row.rounds), won: Number(row.won),
          lost: Number(row.lost), active: Number(row.active), refunded: Number(row.refunded),
          staked, pending, winnings, refunds, net: winnings - (staked - pending - refunds),
        }
      })
      const totals = {
        bets: safeTotal(players.map(player => player.bets)),
        staked: safeTotal(players.map(player => player.staked)),
        winnings: safeTotal(players.map(player => player.winnings)),
        pending: safeTotal(players.map(player => player.pending)),
        refunds: safeTotal(players.map(player => player.refunds)),
        active: safeTotal(players.map(player => player.active)),
        won: safeTotal(players.map(player => player.won)),
      }

      const player = players.find(item => item.id === playerId)
      const pageSize = 8
      const pages = Math.ceil((player?.bets ?? 0) / pageSize)
      const currentPage = Math.min(page, pages)
      const tickets = player ? (await query(transaction, `
        SELECT b.id, b.round_id, b.predicted_at, b.created_at, b.stake, b.status, b.payout
        FROM scolo_predictions b ${filter} ${selected ? 'AND' : 'WHERE'} b.player_id = ?
        ORDER BY b.created_at DESC, b.id DESC LIMIT ? OFFSET ?`,
      [...args, player.id, pageSize, (currentPage - 1) * pageSize])).map(prediction) : []

      return { environment: this.environment, roundId, rounds, players, totals, tickets, page: currentPage, pages }
    })
  }

  async getPlayerGame(userId: string): Promise<PlayerGame> {
    textInput(userId, 'Identité')
    return this.read(async transaction => {
      const player = (await query(transaction, 'SELECT p.id, w.balance FROM scolo_players p JOIN scolo_wallets w ON w.player_id = p.id WHERE p.clerk_user_id = ?', [userId]))[0]
      if (!player) throw new GameError('PLAYER_NOT_FOUND', 'Le portefeuille doit être initialisé après connexion.')
      const rows = await query(transaction, 'SELECT * FROM scolo_predictions WHERE player_id = ? ORDER BY created_at DESC, id DESC', [String(player.id)])
      return {
        balance: Number(player.balance),
        committed: safeTotal(rows.filter(row => row.status === 'active').map(row => Number(row.stake))),
        predictions: rows.map(prediction),
      }
    })
  }

  async placePrediction(input: PlacePredictionInput) {
    textInput(input.userId, 'Identité')
    textInput(input.roundId, 'Manche')
    textInput(input.idempotencyKey, 'Clé de confirmation', 128)
    const predictedAt = gameDayStart(inputDate(input.predictedAt, 'Date du pronostic'))
    if (!Number.isSafeInteger(input.stake) || input.stake < 1) throw new GameError('INVALID_INPUT', 'La mise doit être un nombre entier de Zikak supérieur ou égal à 1.')
    return this.write(async transaction => {
      const now = this.clock().getTime()
      const player = await this.ensurePlayerIn(transaction, input, now)
      const playerId = String(player.id)
      const existing = (await query(transaction, 'SELECT * FROM scolo_predictions WHERE player_id = ? AND round_id = ? AND idempotency_key = ?', [playerId, input.roundId, input.idempotencyKey]))[0]
      if (existing) {
        if (gameDayStart(Number(existing.predicted_at)) !== predictedAt || Number(existing.stake) !== input.stake) {
          throw new GameError('IDEMPOTENCY_CONFLICT', 'Cette confirmation a déjà été utilisée pour un autre pronostic.')
        }
        const wallet = (await query(transaction, 'SELECT balance FROM scolo_wallets WHERE player_id = ?', [playerId]))[0]!
        return { prediction: prediction(existing), balance: Number(wallet.balance) }
      }
      const round = (await query(transaction, 'SELECT * FROM scolo_rounds WHERE id = ?', [input.roundId]))[0]
      if (!round || round.status !== 'open') throw new GameError('ROUND_CLOSED', 'Cette manche est terminée. Actualise la page pour jouer la suivante.')
      if (predictedAt < gameDayStart(now)) throw new GameError('INVALID_INPUT', 'Choisis aujourd’hui ou une date à venir.')
      const stakes = await query(transaction, "SELECT stake FROM scolo_predictions WHERE round_id = ? AND status = 'active'", [input.roundId])
      safeTotal([...stakes.map(row => Number(row.stake)), input.stake])
      const debited = await query(transaction, 'UPDATE scolo_wallets SET balance = balance - ? WHERE player_id = ? AND balance >= ? RETURNING balance', [input.stake, playerId, input.stake])
      if (!debited.length) throw new GameError('INSUFFICIENT_BALANCE', 'Tu n’as pas assez de Zikak disponibles pour cette mise.')
      const id = this.newId()
      const inserted = (await query(transaction,
        "INSERT INTO scolo_predictions (id, player_id, round_id, predicted_at, stake, created_at, idempotency_key, status, payout) VALUES (?, ?, ?, ?, ?, ?, ?, 'active', 0) RETURNING *",
        [id, playerId, input.roundId, predictedAt, input.stake, now, input.idempotencyKey]))[0]!
      await this.ledger(transaction, playerId, -input.stake, 'reserve', `prediction:${id}`, now)
      await enqueueParticipationTweet(transaction, input.roundId, now, this.tweetEnabled, playerId)
      return { prediction: prediction(inserted), balance: Number(debited[0]!.balance) }
    })
  }

  async addHistoricalAppearance(input: HistoricalAppearanceInput): Promise<Appearance> {
    const observedAt = this.validateObservation(input.observedAt, input.tool)
    textInput(input.idempotencyKey, 'Clé de confirmation', 128)
    textInput(input.actorUserId, 'Administrateur')
    return this.write(async transaction => {
      const existing = (await query(transaction, 'SELECT * FROM scolo_history_additions WHERE idempotency_key = ?', [input.idempotencyKey]))[0]
      if (existing) {
        if (Number(existing.observed_at) !== observedAt || existing.tool !== input.tool || existing.actor_clerk_user_id !== input.actorUserId) {
          throw new GameError('IDEMPOTENCY_CONFLICT', 'Cette confirmation a déjà servi pour une autre apparition.')
        }
        return { id: Number(existing.appearance_id), occurredAt: iso(Math.floor(observedAt / 1000) * 1000), tool: input.tool }
      }
      const round = (await query(transaction, "SELECT opened_at FROM scolo_rounds WHERE status = 'open'"))[0]
      if (!round) throw new GameError('ROUND_CLOSED', 'Aucune manche ouverte. Actualise la page avant de continuer.')
      if (observedAt > Number(round.opened_at)) {
        throw new GameError('INVALID_INPUT', 'Cette apparition concerne la manche en cours. Utilise « Déclarer et régler la manche » pour répartir la cagnotte.')
      }
      const seconds = Math.floor(observedAt / 1000)
      const duplicate = await query(transaction, 'SELECT id FROM "scolo-data" WHERE created_at = ? LIMIT 1', [seconds])
      if (duplicate.length) throw new GameError('INVALID_INPUT', 'Une apparition est déjà enregistrée à cette date et cette heure.')
      const appearance = (await query(transaction, 'INSERT INTO "scolo-data" (created_at, tool) VALUES (?, ?) RETURNING id', [seconds, input.tool]))[0]!
      await transaction.execute({
        sql: 'INSERT INTO scolo_history_additions (idempotency_key, observed_at, tool, appearance_id, actor_clerk_user_id, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        args: [input.idempotencyKey, observedAt, input.tool, Number(appearance.id), input.actorUserId, this.clock().getTime()],
      })
      return { id: Number(appearance.id), occurredAt: iso(seconds * 1000), tool: input.tool }
    })
  }

  private async tickets(transaction: Transaction, roundId: string): Promise<SettlementTicket[]> {
    return (await query(transaction, 'SELECT b.*, p.display_name FROM scolo_predictions b JOIN scolo_players p ON p.id = b.player_id WHERE b.round_id = ? ORDER BY b.created_at, b.id', [roundId]))
      .map(row => ({ id: String(row.id), playerId: String(row.player_id), playerName: String(row.display_name), predictedAt: Number(row.predicted_at), createdAt: Number(row.created_at), stake: Number(row.stake) }))
  }

  private async balances(transaction: Transaction, roundId: string) {
    return new Map((await query(transaction, 'SELECT DISTINCT w.player_id, w.balance FROM scolo_wallets w JOIN scolo_predictions b ON b.player_id = w.player_id WHERE b.round_id = ?', [roundId]))
      .map(row => [String(row.player_id), Number(row.balance)] as const))
  }

  private validateObservation(date: Date, tool: string) {
    const observedAt = inputDate(date, 'Date de l’apparition')
    if (!['digrain', 'sandale', 'coutelas', 'capes'].includes(tool)) throw new GameError('INVALID_INPUT', 'Choisis une arme disponible.')
    if (observedAt > this.clock().getTime()) throw new GameError('INVALID_INPUT', 'L’apparition ne peut pas être dans le futur.')
    return observedAt
  }

  private validateSettlement(input: SettlementInput) {
    textInput(input.roundId, 'Manche')
    return this.validateObservation(input.observedAt, input.tool)
  }

  private async previewIn(transaction: Transaction, input: SettlementInput): Promise<{ result: SettlementResult; startingPotPayouts: Map<string, number> }> {
    const observedAt = this.validateSettlement(input)
    const existing = (await query(transaction, 'SELECT * FROM scolo_settlements WHERE round_id = ?', [input.roundId]))[0]
    if (existing) {
      if (Number(existing.observed_at) !== observedAt || existing.tool !== input.tool) {
        throw new GameError('IDEMPOTENCY_CONFLICT', 'Cette manche a déjà été réglée avec une autre apparition.')
      }
      return { result: await this.storedSettlement(transaction, existing), startingPotPayouts: new Map() }
    }
    const round = (await query(transaction, 'SELECT * FROM scolo_rounds WHERE id = ?', [input.roundId]))[0]
    if (!round || round.status !== 'open') throw new GameError('ROUND_CLOSED', 'Cette manche est déjà terminée.')
    if (observedAt <= Number(round.opened_at)) throw new GameError('INVALID_INPUT', 'L’apparition doit être postérieure à l’ouverture de cette manche.')
    const { startingPotPayouts, ...calculation } = calculateSettlement(
      await this.tickets(transaction, input.roundId), observedAt,
      await this.balances(transaction, input.roundId), Number(round.starting_pot),
    )
    return { result: { roundId: input.roundId, observedAt: iso(observedAt), tool: input.tool, ...calculation }, startingPotPayouts }
  }

  async previewSettlement(input: SettlementInput): Promise<SettlementResult> {
    return this.read(async transaction => (await this.previewIn(transaction, input)).result)
  }

  async settleRound(input: SettlementInput): Promise<SettlementResult> {
    return this.write(async transaction => {
      const { result, startingPotPayouts } = await this.previewIn(transaction, input)
      if (result.nextRoundId) return result
      const now = this.clock().getTime()
      const tickets = await this.tickets(transaction, input.roundId)
      const byId = new Map(tickets.map(ticket => [ticket.id, ticket]))
      const replayBonuses = calculateReplayBonuses(tickets, result.entries, await this.balances(transaction, input.roundId))
      const startingPotByPlayer = new Map<string, number>()
      for (const entry of result.entries) {
        const ticket = byId.get(entry.predictionId)!
        await transaction.execute({ sql: 'UPDATE scolo_predictions SET status = ?, payout = ? WHERE id = ? AND status = ?', args: [entry.outcome, entry.payout, ticket.id, 'active'] })
        const startingPotPayout = startingPotPayouts.get(ticket.id) ?? 0
        const stakePayout = entry.payout - startingPotPayout
        if (stakePayout > 0) {
          await this.credit(transaction, ticket.playerId, stakePayout, entry.outcome === 'refunded' ? 'refund' : 'payout', `settlement:${input.roundId}:${ticket.id}`, now)
        }
        if (startingPotPayout > 0) {
          startingPotByPlayer.set(ticket.playerId, safeTotal([startingPotByPlayer.get(ticket.playerId) ?? 0, startingPotPayout]))
        }
      }
      for (const [playerId, amount] of startingPotByPlayer) {
        await this.credit(transaction, playerId, amount, 'starting_pot', `starting-pot:${input.roundId}:${playerId}`, now)
      }
      for (const bonus of replayBonuses) {
        await this.credit(transaction, bonus.playerId, bonus.amount, 'round_bonus', `round-bonus:${input.roundId}:${bonus.playerId}`, now)
      }
      await transaction.execute({ sql: "UPDATE scolo_rounds SET status = 'settled', closed_at = ? WHERE id = ? AND status = 'open'", args: [now, input.roundId] })
      const nextRoundId = this.newId()
      await transaction.execute({
        sql: "INSERT INTO scolo_rounds (id, opened_at, status, starting_pot) VALUES (?, ?, 'open', ?)",
        args: [nextRoundId, now, safeTotal([STARTING_POT.amount, result.startingPotCarried])],
      })
      const previousAppearance = (await query(transaction, 'SELECT MAX(created_at) AS occurred_at FROM "scolo-data" WHERE created_at <= ?', [Math.floor(input.observedAt.getTime() / 1000)]))[0]!
      const appearance = (await query(transaction, 'INSERT INTO "scolo-data" (created_at, tool) VALUES (?, ?) RETURNING id', [Math.floor(input.observedAt.getTime() / 1000), input.tool]))[0]!
      await transaction.execute({
        sql: 'INSERT INTO scolo_settlements (round_id, observed_at, tool, declared_at, pot, total_refunded, winning_distance_ms, next_round_id, appearance_id, starting_pot_distributed) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        args: [input.roundId, input.observedAt.getTime(), input.tool, now, result.pot, result.totalRefunded, result.winningDistanceMs, nextRoundId, Number(appearance.id), result.startingPotDistributed],
      })
      const winners = new Map<string, { name: string; amount: number }>()
      for (const entry of result.entries.filter(entry => entry.outcome === 'won')) {
        const ticket = byId.get(entry.predictionId)!
        const winner = winners.get(ticket.playerId) ?? { name: ticket.playerName, amount: 0 }
        winner.amount = safeTotal([winner.amount, entry.payout])
        winners.set(ticket.playerId, winner)
      }
      if (this.emailEnabled) await queueResults(transaction, {
        roundId: input.roundId, now, observedAt: input.observedAt,
        startingPot: safeTotal([STARTING_POT.amount, result.startingPotCarried]),
      })
      await enqueueAppearanceTweet(transaction, {
        appearanceId: Number(appearance.id), observedAt: input.observedAt, tool: input.tool, createdAt: now,
        previousAppearanceAt: previousAppearance.occurred_at === null ? null : Number(previousAppearance.occurred_at) * 1000,
        winners: [...winners.values()], totalRefunded: result.totalRefunded,
      }, this.tweetEnabled)
      await transaction.execute({ sql: "UPDATE scolo_participation_tweets SET status='skipped',error_code='ROUND_CLOSED' WHERE round_id=? AND status='pending'", args: [input.roundId] })
      if (this.zikakApplicationId) await enqueuePointJobs(transaction, {
        roundId: input.roundId, applicationId: this.zikakApplicationId, now, id: this.newId,
      })
      return { ...result, nextRoundId, appearanceId: Number(appearance.id) }
    })
  }

  private async storedSettlement(transaction: Transaction, row: Row): Promise<SettlementResult> {
    const entries = (await query(transaction, 'SELECT b.*, p.display_name FROM scolo_predictions b JOIN scolo_players p ON p.id = b.player_id WHERE b.round_id = ? ORDER BY b.created_at, b.id', [String(row.round_id)]))
      .map(ticket => ({ predictionId: String(ticket.id), playerName: String(ticket.display_name), predictedAt: iso(ticket.predicted_at), stake: Number(ticket.stake), outcome: String(ticket.status) as 'won' | 'lost' | 'refunded', payout: Number(ticket.payout) }))
    // Read the actual credits, not today's rule: historical rounds stay unchanged.
    const replayBonuses = (await query(transaction, "SELECT p.display_name, e.amount FROM scolo_wallet_entries e JOIN scolo_players p ON p.id = e.player_id WHERE e.kind = 'round_bonus' AND e.reference = 'round-bonus:' || ? || ':' || p.id ORDER BY p.id", [String(row.round_id)]))
      .map(bonus => ({ playerName: String(bonus.display_name), amount: Number(bonus.amount) }))
    const round = (await query(transaction, 'SELECT starting_pot FROM scolo_rounds WHERE id = ?', [String(row.round_id)]))[0]!
    const startingPotDistributed = Number(row.starting_pot_distributed)
    return { roundId: String(row.round_id), appearanceId: Number(row.appearance_id), observedAt: iso(row.observed_at), tool: String(row.tool), pot: Number(row.pot), startingPotDistributed, startingPotCarried: Number(round.starting_pot) - startingPotDistributed, totalRefunded: Number(row.total_refunded), winningDistanceMs: row.winning_distance_ms === null ? null : Number(row.winning_distance_ms), nextRoundId: String(row.next_round_id), entries, replayBonuses, totalReplayBonus: safeTotal(replayBonuses.map(bonus => bonus.amount)) }
  }
}

export async function createGameService(client: Client, options: ClockOptions = {}) {
  return new GameService(client, options).initialize()
}
