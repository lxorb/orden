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
export const idle = (): Promise<void> =>
  typeof requestIdleCallback === 'function' ? new Promise((go) => requestIdleCallback(() => go())) : waited()
