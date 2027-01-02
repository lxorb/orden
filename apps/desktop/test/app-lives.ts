import { afterEach, expect, vi } from 'vitest'
import { tableHeard } from './effects/settle'
import { stopTimers } from './loads'

export interface Life {
  persist(): void
  persisted: Promise<boolean>
  restore(): Promise<unknown>
  writesSettled(): Promise<void>
}
type App = typeof import('../src/lib/workspace/src/api')
export const onlyNames = (key = 'orden:workspace') =>
  vi.waitFor(() => expect(localStorage.getItem(key) ?? '').not.toMatch(/"doc":"[^"]/), { interval: 1, timeout: 5_000 })
const heard: (() => void)[] = []
for (const target of [globalThis.window, globalThis.document] as (EventTarget | undefined)[]) {
  if (!target) continue
  const listen = target.addEventListener.bind(target)
  target.addEventListener = (...[kind, listener, how]: Parameters<EventTarget['addEventListener']>) => {
    heard.push(() => target.removeEventListener(kind, listener, how))
    listen(kind, listener, how)
  }
}
globalThis.BroadcastChannel = class extends globalThis.BroadcastChannel {
  constructor(name: string) {
    super(name)
    heard.push(() => this.close())
  }
}
let alive: Life | null = null
export async function appStops(): Promise<void> {
  if (alive) alive.persist = () => undefined
  alive = null
  do {
    for (const stop of heard.splice(0)) stop()
    await vi.dynamicImportSettled()
    await tableHeard()
  } while (stopTimers() + heard.length)
}
export async function appEnds(): Promise<void> {
  const ending = alive
  if (!ending) return
  const { providePort } = await import('@orden/contracts')
  const { internal } = await import('../src/lib/platform/src/api')
  const { loadWritten } = await import('../src/lib/session/src/api')
  ending.persist = () => undefined
  await ending.writesSettled()
  await ending.persisted
  await (await loadWritten()).keysLeft(0)
  await onlyNames()
  providePort('backend.internal', { invoke: () => new Promise<never>(() => undefined) })
  internal.routed = () => true
  await appStops()
}
export async function appStarts(before?: () => unknown): Promise<App> {
  await appStops()
  vi.resetModules()
  await before?.()
  const app = await import('../src/lib/workspace/src/api')
  alive = app.workspace
  return app
}
export async function doorsShut(): Promise<void> {
  const { startup } = await import('../src/lib/launch/src/api')
  const turn = startup.turn.bind(startup)
  startup.turn = (stage) => (stage === 'doors' ? new Promise(() => undefined) : turn(stage))
}
afterEach(appStops)
