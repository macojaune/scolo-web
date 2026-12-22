import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { ArcadeGame } from '../../game/weapons/catalog'

export function readWeaponImage(weapon: ArcadeGame | 'capes') {
  return readFile(join(process.cwd(), weapon === 'digrain' ? 'assets' : 'public', `${weapon}.png`))
}
