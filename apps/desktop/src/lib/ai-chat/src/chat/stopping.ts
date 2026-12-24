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
export function ending<T>(signal: AbortSignal, work: Promise<T>, stop: () => void, late: () => T): Promise<T> {
  return new Promise((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const stopped = () => {
      timer = setTimeout(() => resolve(late()), STOPPING)
      stop()
    }
    if (signal.aborted) stopped()
    else signal.addEventListener('abort', stopped, { once: true })
    const settled = () => {
      clearTimeout(timer)
      signal.removeEventListener('abort', stopped)
    }
    work.then(resolve, reject).finally(settled)
  })
}
