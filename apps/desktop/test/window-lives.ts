import { vi } from 'vitest'

interface Life {
  persist(): boolean
  restore(): Promise<void>
  writesSettled(): Promise<void>
}
export async function firstStart(workspace: Life): Promise<void> {
  localStorage.setItem('orden:seeded', 'yes')
  localStorage.setItem('orden:workspace', '{}')
  await workspace.restore()
}
export async function endLife(workspace: Life): Promise<void> {
  const { providePort } = await import('@orden/contracts')
  const { internal } = await import('../src/lib/platform/src/api')
  vi.spyOn(workspace, 'persist').mockReturnValue(true)
  await workspace.writesSettled()
  providePort('backend.internal', { invoke: () => new Promise<never>(() => undefined) })
  internal.routed = () => true
}
