import type { GetServerSideProps } from 'next'
import { env } from '~/env'
import { unlockedGames } from '../arcade/unlocks'
import { getDatabaseClient } from '../db'
import { readSocialCardData, socialMetadata, unavailableSocialCardData, type SocialMetadata } from './preview-data'

export type SocialPageProps = { social: SocialMetadata; houseUrl: string | null }

const legacyLeaderboards = new Map([['1', 'sandale'], ['2', 'digrain'], ['3', 'coutelas']])

export const getSocialPageProps: GetServerSideProps<SocialPageProps> = async ({ query, resolvedUrl }) => {
  const legacyGame = typeof query.classement === 'string' ? legacyLeaderboards.get(query.classement) : undefined
  if (query.jeu !== undefined || query.classement !== undefined) {
    const games = await unlockedGames(getDatabaseClient(env))
    for (const value of [query.jeu, legacyGame ?? query.classement]) {
      if (value !== undefined && !games.some(game => game === value)) return { notFound: true }
    }
  }
  if (legacyGame) {
    const url = new URL(resolvedUrl, env.APP_URL)
    url.searchParams.set('classement', legacyGame)
    return { redirect: { destination: url.pathname + url.search, permanent: false } }
  }

  let data = unavailableSocialCardData()
  try { data = await readSocialCardData(getDatabaseClient(env), env.SCOLO_WALLET_MODE) }
  catch { /* Metadata must remain available even when the game is temporarily unavailable. */ }
  return { props: { social: socialMetadata(data, env.APP_URL), houseUrl: env.MACOMISYON_HOUSE_URL ?? null } }
}
