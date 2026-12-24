import { onePerKey } from '../../platform/src/api'

export const inTurn = onePerKey()
export function waitedUntil(ms: number, until: AbortSignal | undefined): Promise<void> {
  return new Promise((go) => {
    const done = () => {
      clearTimeout(timer)
      until?.removeEventListener('abort', done)
      go()
    }
    const timer = setTimeout(done, until?.aborted ? 0 : ms)
    until?.addEventListener('abort', done, { once: true })
  })
}
export function startsBefore<T>(
  over: AbortSignal | undefined,
  late: (over: AbortSignal) => Error,
  queue: (run: () => Promise<T>) => Promise<T>,
  run: () => Promise<T>,
): Promise<T> {
  if (!over) return queue(run)
  if (over.aborted) return Promise.reject(late(over))
  let begun = false
  const turn = queue(() => {
    if (over.aborted) return Promise.reject(late(over))
    begun = true
    return run()
  })
  return new Promise<T>((resolve, reject) => {
    const passed = () => {
      if (!begun) reject(late(over))
    }
    over.addEventListener('abort', passed, { once: true })
    void turn.then(resolve, reject).finally(() => over.removeEventListener('abort', passed))
  })
}
