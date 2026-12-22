import { useId, type ReactNode } from 'react'
import { Tabs, TabsList, TabsTrigger } from '~/components/motion/tabs'
import { gameTitle, type ArcadeGame as Game } from '~/game/weapons/catalog'
import styles from './LeaderboardTabs.module.css'

type Props = {
  games: Game[]
  value: Game
  onValueChange: (game: Game) => void
  children: ReactNode
}

export function LeaderboardTabs({ games, value, onValueChange, children }: Props) {
  const id = useId()
  const panelId = `${id}-panel`

  return <Tabs variant="segment" value={value} onValueChange={next => {
    const game = games.find(id => id === next)
    if (game) onValueChange(game)
  }} labels={{ scrollLeft: 'Défiler vers la gauche', scrollRight: 'Défiler vers la droite' }}>
    <TabsList aria-label="Classements des jeux" className={`grid w-full ${games.length === 2 ? 'grid-cols-2' : 'grid-cols-3'} ${styles.list}`}>
      {games.map(game => <TabsTrigger key={game} id={`${id}-${game}`} aria-controls={panelId} value={game} className={styles.tab} indicatorClassName={styles.indicator}>
        {gameTitle(game)}
      </TabsTrigger>)}
    </TabsList>
    <div role="tabpanel" id={panelId} aria-labelledby={`${id}-${value}`} tabIndex={0}>
      {children}
    </div>
  </Tabs>
}
