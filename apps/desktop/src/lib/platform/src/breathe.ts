import { waited } from './timing'

interface Yields {
  yield?: () => Promise<void>
}
export function breathe(): Promise<void> {
  const scheduler = (globalThis as { scheduler?: Yields }).scheduler
  if (scheduler?.yield) return scheduler.yield()
  return waited()
}
const SLICE = 5
let breathed = 0
export async function* paced<T>(all: Iterable<T>): AsyncGenerator<T, void, undefined> {
  for (const one of all) {
    if (performance.now() - breathed > SLICE) {
      await breathe()
      breathed = performance.now()
    }
    yield one
  }
}
const ABREAST = 32
export async function abreast<T, R>(all: readonly T[], run: (one: T) => Promise<R>, most = ABREAST): Promise<R[]> {
  const left = [...all].entries()
  const answers: R[] = []
  const runs = async () => {
    for (const [at, one] of left) answers[at] = await run(one)
  }
  for (const one of await Promise.allSettled(Array.from({ length: most }, runs)))
    if (one.status === 'rejected') throw one.reason
  return answers
}
export const idle = (): Promise<void> =>
  typeof requestIdleCallback === 'function' ? new Promise((go) => requestIdleCallback(() => go())) : waited()
