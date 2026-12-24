const turns = new Map<string, Promise<unknown>>()
export function inTurn<T>(key: string, run: () => Promise<T>): Promise<T> {
  const mine = (turns.get(key) ?? Promise.resolve()).then(run, run)
  const done = mine.then(
    () => undefined,
    () => undefined,
  )
  turns.set(key, done)
  void done.then(() => {
    if (turns.get(key) === done) turns.delete(key)
  })
  return mine
}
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
