import { log, amend, invoke, type Recorded, recorded } from '../../platform/src/api'
import { restate } from './moved'
import { moveEnds } from './moves'
import { OUTSIDE_FOLDER } from '@orden/contracts'
import { noteRootsMoved } from './roots-moved'

const settled = (_told: Recorded): Promise<boolean> =>
  invoke('settle_outside').then(
    () => true,
    () => false,
  )
export async function takeIn(): Promise<boolean> {
  const taken = await invoke('take_in_outside').catch((error: unknown) => {
    log('error', `the spaces folder outside Orden's own: ${String(error)}`)
    return null
  })
  if (!taken) return false
  let restated = 0
  for (const { from, to } of taken.moved) {
    restated += restate(from, to)
    await moveEnds([{ from, to, kind: 'space' }])
  }
  noteRootsMoved(taken.moved)
  amend(OUTSIDE_FOLDER, () => ({ folder: taken.folder, left: taken.left }))
  if (taken.left.length) return restated > 0
  const done = await recorded().then(settled, () => false)
  return restated > 0 || (done && taken.moved.length > 0)
}
