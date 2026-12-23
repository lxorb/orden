import { pressLoaded } from '@orden/contracts'
import { time } from './time.svelte'

export function startTimer(): void {
  const last = time.lastUsed
  if (last) time.start(last.id)
  else void pressLoaded(() => import('./open')).then(({ openTime }) => openTime())
}
export function stopTimer(): void {
  time.stop()
}
