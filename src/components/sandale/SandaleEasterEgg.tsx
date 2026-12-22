import dynamic from 'next/dynamic'
import Image from 'next/image'
import { useEffect, useRef, useState } from 'react'
import type { ArcadeGame } from '~/game/weapons/catalog'
import { hasSeenScore, markScoreSeen } from '~/game/sandale/pending-scores'
import SandaleLeaderboard from './SandaleLeaderboard'
import { useScoreRecovery } from './useScoreRecovery'
import styles from './SandaleGame.module.css'

const SandaleGame = dynamic(() => import('./SandaleGame'), {
  ssr: false,
  loading: () => <span className={styles.loading} role="status">La sandale arrive…</span>,
})

export default function SandaleEasterEgg({ games, recordsOpen, onExitLink, showScore }: {
  games: ArcadeGame[]
  recordsOpen: boolean
  onExitLink?: () => void
  showScore: boolean
}) {
  const [open, setOpen] = useState(Boolean(onExitLink) && !showScore)
  const [rankingOpen, setRankingOpen] = useState(showScore)
  const [gameKey, setGameKey] = useState(0)
  const scores = useScoreRecovery()
  const trigger = useRef<HTMLButtonElement>(null)
  const playedHere = useRef(Boolean(onExitLink))
  const recovered = useRef(new Set<string>())
  useEffect(() => {
    const pending = scores.pending.data
    if (!playedHere.current && pending && !scores.busy && !recovered.current.has(pending.id) && (!pending.claimed || !hasSeenScore(pending.id))) {
      recovered.current.add(pending.id)
      if (!recordsOpen) setRankingOpen(true)
    }
  }, [scores.pending.data, scores.busy, recordsOpen])
  useEffect(() => { if (rankingOpen && scores.pending.data?.claimed) markScoreSeen(scores.pending.data.id) }, [rankingOpen, scores.pending.data])
  return <div className={styles.slot} data-testid="sandale-slot">
    {open ? <SandaleGame key={gameKey} onLeaderboard={() => setRankingOpen(true)} onClose={() => {
      if (onExitLink) return onExitLink()
      setOpen(false)
      requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }))
    }} /> : <button ref={trigger} className={styles.trigger} type="button"
      aria-label="Jouer à la sandale" title="Jouer à la sandale" onClick={() => { playedHere.current = true; setOpen(true) }}>
      <Image src="/sandale.png" width={200} height={200} alt="Sandale" unoptimized />
    </button>}
    <SandaleLeaderboard games={games} open={rankingOpen && !recordsOpen} onClose={() => {
      setRankingOpen(false)
      if (!open) onExitLink?.()
    }} scores={scores} onReplay={() => { setRankingOpen(false); setGameKey(value => value + 1); setOpen(true) }} />
  </div>
}
