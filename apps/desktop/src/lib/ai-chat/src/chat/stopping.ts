import { unawaited } from '@orden/contracts'

const STOPPING = 10_000

export function until<T>(signal: AbortSignal, work: Promise<T>, late?: (value: T) => void): Promise<T> {
  return new Promise((resolve, reject) => {
    const stop = () => {
      reject(new DOMException('stopped', 'AbortError'))
      work.then(late, () => undefined)
    }
    if (signal.aborted) {
      stop()
      return
    }
    signal.addEventListener('abort', stop, { once: true })
    work.finally(() => signal.removeEventListener('abort', stop)).then(resolve, reject)
  })
}
export function atMost<T, Late>(ms: number, work: Promise<T>, late: Late, over?: AbortSignal): Promise<T | Late> {
  return new Promise((resolve, reject) => {
    const settled = () => {
      clearTimeout(timer)
      over?.removeEventListener('abort', give)
    }
    const give = () => {
      settled()
      resolve(late)
    }
    const timer = setTimeout(give, ms)
    over?.addEventListener('abort', give)
    if (over?.aborted) give()
    work.finally(settled).then(resolve, reject)
  })
}
export async function* each<T>(signal: AbortSignal, source: AsyncGenerator<T>): AsyncGenerator<T> {
  try {
    for (;;) {
      const next = await until(signal, source.next())
      if (next.done) return
      yield next.value
    }
  } finally {
    unawaited(source.return(undefined).catch(() => undefined))
  }
}
export function ending<T>(
  signal: AbortSignal,
  work: Promise<T>,
  stopTaken: () => Promise<unknown>,
  late: () => T,
): Promise<T> {
  return new Promise((resolve, reject) => {
    let over = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const wait = () => {
      if (!over) timer = setTimeout(() => resolve(late()), STOPPING)
    }
    const stopped = () => unawaited(stopTaken().then(wait, () => undefined))
    if (signal.aborted) stopped()
    else signal.addEventListener('abort', stopped, { once: true })
    const settled = () => {
      over = true
      clearTimeout(timer)
      signal.removeEventListener('abort', stopped)
    }
    work.then(resolve, reject).finally(settled)
  })
}
