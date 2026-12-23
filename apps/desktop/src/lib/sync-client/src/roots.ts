import { movedTo, samePath } from '../../platform/src/api'
import type { Core } from './core'
import { workspace } from './ports'

export async function followRoots(core: Pick<Core, 'spaces' | 'rootMoved' | 'commit'>) {
  const moves = workspace().rootMoves()
  if (!moves.length) return
  for (const space of core.spaces.values()) {
    let to: string | null = null
    for (const { from, to: now } of moves) {
      to = movedTo(space.row.root, from, now)
      if (to !== null) break
    }
    const taken = [...core.spaces.values()].some((one) => samePath(one.row.root, to ?? ''))
    if (to !== null && !taken) core.rootMoved(space.id, to)
  }
  await core.commit()
  workspace().forgetRootMoves()
}
