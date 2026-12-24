import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { expect, vi } from 'vitest'

interface Life {
  persist(): void
  persisted: Promise<boolean>
  restore(): Promise<void>
  writesSettled(): Promise<void>
}
export const onlyNames = (key = 'orden:workspace') =>
  vi.waitFor(() => expect(localStorage.getItem(key) ?? '').not.toMatch(/"doc":"[^"]/), { interval: 1, timeout: 5_000 })
let used = false
export function nothingKept() {
  localStorage.clear()
  vi.stubGlobal('indexedDB', new IDBFactory())
  used = false
}
export async function firstStart(workspace: Life): Promise<void> {
  expect(used, 'a first start after another one needs nothingKept()').toBe(false)
  used = true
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
