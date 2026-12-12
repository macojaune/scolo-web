import { startEmailWorker } from '../mail/runtime'
import type { Client } from '@libsql/client'
import { env } from '../../env.js'
import { getDatabaseClient } from '../db'
import { createGameService, type GameService } from './service'
import type { WalletMode } from './types'
import { applicationEnvironment, pointSyncConfiguration } from '../../config.js'
import { startPointSyncWorker, stopPointSyncWorker } from '../zikak/runtime'
import { startAppearancePublicationWorker } from '../social/appearance-publication'

const globalForGame = globalThis as unknown as { scoloGame?: { client: Client; mode: WalletMode; environment: string; tweetEnabled: boolean; emailEnabled: boolean; zikakApplicationId?: string; service: Promise<GameService> } }

export async function getGameService(): Promise<GameService> {
  const client = getDatabaseClient(env)
  const mode = env.SCOLO_WALLET_MODE
  const environment = applicationEnvironment(env)
  const emailEnabled = env.SCOLO_EMAILS_ENABLED === 'true'
  const tweetEnabled = env.SCOLO_TWEETS_ENABLED === 'true'
  const sync = pointSyncConfiguration(env)
  if (!sync) stopPointSyncWorker(client)
  if (!globalForGame.scoloGame || globalForGame.scoloGame.client !== client || globalForGame.scoloGame.mode !== mode || globalForGame.scoloGame.environment !== environment || globalForGame.scoloGame.emailEnabled !== emailEnabled || globalForGame.scoloGame.tweetEnabled !== tweetEnabled || globalForGame.scoloGame.zikakApplicationId !== sync?.applicationId) {
    stopPointSyncWorker(client)
    const service = createGameService(client, { walletMode: mode, environment, tweetEnabled, emailEnabled, zikakApplicationId: sync?.applicationId })
    globalForGame.scoloGame = { client, mode, environment, tweetEnabled, emailEnabled, zikakApplicationId: sync?.applicationId, service }
    void service.catch(() => {
      if (globalForGame.scoloGame?.service === service) globalForGame.scoloGame = undefined
    })
  }
  const service = await globalForGame.scoloGame.service
  startAppearancePublicationWorker(client)
  if (emailEnabled) startEmailWorker(client)
  if (sync) startPointSyncWorker(client, sync)
  return service
}

export { GameError } from './types'
export type * from './types'
