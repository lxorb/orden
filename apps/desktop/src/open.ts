import { unawaited } from '@orden/contracts'
import { isSession, type Older, recorded, sessionOf, takeBack } from './lib/storage/src/api'

interface Internals {
  invoke: <Answer>(command: string) => Promise<Answer>
}
const internals = (window as unknown as { __TAURI_INTERNALS__?: Internals }).__TAURI_INTERNALS__
async function olderCopy(): Promise<Older | null> {
  const copy = await internals?.invoke<Older | null>('kept_left')
  if (!copy) return null
  const now = Date.now()
  const sessions = Object.keys(copy.values).filter(isSession)
  return { ...copy, aside: Object.fromEntries(sessions.map((key, at) => [key, sessionOf(now + at)])) }
}
async function start(): Promise<void> {
  const older = olderCopy()
  await takeBack(older)
  if (!(await older)) return
  unawaited(
    recorded()
      .then(() => internals?.invoke('kept_taken'))
      .catch(() => undefined),
  )
}
export async function open(page: () => Promise<unknown>): Promise<void> {
  if (!document.documentElement.dataset.demo) await start().catch(() => undefined)
  await page()
}
