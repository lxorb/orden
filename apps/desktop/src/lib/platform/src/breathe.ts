import { waited } from './timing'

interface Yields {
  yield?: () => Promise<void>
}
export function breathe(): Promise<void> {
  const scheduler = (globalThis as { scheduler?: Yields }).scheduler
  if (scheduler?.yield) return scheduler.yield()
  return waited()
}
export const idle = (): Promise<void> =>
  typeof requestIdleCallback === 'function' ? new Promise((go) => requestIdleCallback(() => go())) : waited()
