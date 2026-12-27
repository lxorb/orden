import { onceLoaded, pressLoaded } from '@orden/contracts'
import { time } from './time.svelte'

const opening = onceLoaded(() => import('./open'))
export function startTimer(): void {
  const last = time.lastUsed
  if (last) time.start(last.id)
  else void pressLoaded(opening).then(({ openTime }) => openTime())
}
export function stopTimer(): void {
  time.stop()
}
