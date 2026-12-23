import dynamic from 'next/dynamic'
import Image from 'next/image'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { WeaponGame } from '~/game/weapons/engine'
import { gameLabel, type ArcadeGame } from '~/game/weapons/catalog'
import { hasSeenScore, markScoreSeen } from '~/game/sandale/pending-scores'
import type { CompletedWeaponScore } from '~/game/sandale/protocol'
import { useScoreRecovery } from '../sandale/useScoreRecovery'
import SandaleLeaderboard from '../sandale/SandaleLeaderboard'
import styles from './Weapons.module.css'
const Game = dynamic(() => import('./WeaponGame'), { ssr:false, loading: () => <p role="status">Préparation du jeu…</p> })
export default function WeaponEasterEgg({ game, games, recordsOpen, onExitLink, showScore, back }: {
  game: WeaponGame
  games: ArcadeGame[]
  recordsOpen: boolean
  onExitLink?: () => void
  showScore: boolean
  back: string
}) {
  const [open,setOpen] = useState(Boolean(onExitLink) && !showScore), [ranking,setRanking] = useState(showScore)
  const [autoStart, setAutoStart] = useState(false)
  const [result, setResult] = useState<CompletedWeaponScore>()
  const dialog = useRef<HTMLDialogElement>(null), played = useRef(Boolean(onExitLink)), seen = useRef(new Set<string>())
  const scores = useScoreRecovery(game)
  const openLeaderboard = useCallback((finished?: CompletedWeaponScore) => {
    dialog.current?.close()
    setResult(finished)
    setOpen(false)
    setRanking(true)
  }, [])
  useEffect(() => {
    if (open && !dialog.current?.open) dialog.current?.showModal()
    else if (!open && dialog.current?.open) dialog.current.close()
  }, [open])
  useEffect(() => {
    const pending = scores.pending.data
    if (!played.current && pending && !scores.busy && !seen.current.has(pending.id) && (!pending.claimed || !hasSeenScore(pending.id))) {
      seen.current.add(pending.id); if (!recordsOpen) setRanking(true)
    }
    if (ranking && pending?.claimed) markScoreSeen(pending.id)
  }, [scores.pending.data,scores.busy,recordsOpen,ranking])
  function close() {
    setOpen(false)
    setRanking(false)
    onExitLink?.()
  }
  return <div className={onExitLink ? undefined : styles.slot}>
    {!onExitLink && <button type="button" className={styles.trigger} aria-label={`Jouer avec ${gameLabel(game)}`} onClick={() => { played.current=true;setAutoStart(false);setOpen(true) }}><Image src={game === 'coutelas' ? '/coutelas.png' : '/api/arcade-image?game=digrain'} width={200} height={200} alt={gameLabel(game)} unoptimized /></button>}
    <dialog ref={dialog} className={styles.dialog} aria-label={`Mini-jeu : ${gameLabel(game)}`} onCancel={close} onClick={event => { if (event.target===event.currentTarget) { const box=event.currentTarget.getBoundingClientRect(); if(event.clientX<box.left||event.clientX>box.right||event.clientY<box.top||event.clientY>box.bottom)close() } }}>
      {open && onExitLink && <button className={styles.back} type="button" onClick={close}>← {back}</button>}
      {open && <Game game={game} autoStart={autoStart} onClose={close} onLeaderboard={openLeaderboard} />}
    </dialog>
    <SandaleLeaderboard games={games} game={game} open={ranking && !recordsOpen} onClose={close} scores={scores} finished={result} onReplay={() => { played.current=true;setRanking(false);setAutoStart(game === 'coutelas');setOpen(true) }} />
  </div>
}
