import { unawaited } from '@orden/contracts'
import { type Older, recorded, takeBack } from './lib/storage/src/api'

interface Internals {
  invoke: <Answer>(command: string) => Promise<Answer>
}
const internals = (window as unknown as { __TAURI_INTERNALS__?: Internals }).__TAURI_INTERNALS__
async function olderCopy(): Promise<Older | null> {
  if (!internals) return null
  return internals.invoke<Older | null>('kept_left').catch(() => null)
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
