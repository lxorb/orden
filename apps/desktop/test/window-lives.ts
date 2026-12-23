import 'fake-indexeddb/auto'
import { expect, vi } from 'vitest'

interface Life {
  persist(): void
  persisted: Promise<boolean>
  restore(): Promise<void>
  writesSettled(): Promise<void>
}
export const onlyNames = (key = 'orden:workspace') =>
  vi.waitFor(() => expect(localStorage.getItem(key) ?? '').not.toMatch(/"doc":"[^"]/), { interval: 1, timeout: 5_000 })
export async function firstStart(workspace: Life): Promise<void> {
  localStorage.setItem('orden:seeded', 'yes')
  localStorage.setItem('orden:workspace', '{}')
  await workspace.restore()
}
export async function endLife(workspace: Life): Promise<void> {
  const { providePort } = await import('@orden/contracts')
  const { internal } = await import('../src/lib/platform/src/api')
  const { loadWritten } = await import('../src/lib/session/src/api')
  vi.spyOn(workspace, 'persist').mockReturnValue(undefined)
  await workspace.writesSettled()
  await workspace.persisted
  await (await loadWritten()).keysLeft(0)
  await onlyNames()
  providePort('backend.internal', { invoke: () => new Promise<never>(() => undefined) })
  internal.routed = () => true
}
