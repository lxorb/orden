import type { UnlistenFn } from '@tauri-apps/api/event'
import type { Chosen, Wires } from '../../crate/src/api'

export { type Anchor, anchorAt, anchored, autoScrollBy, Heights, slotsFor } from './heights'
export { LongList, measuredRow, type Place, scrollerOf, tokenFloor, tokenRow } from './long-list.svelte'
export type { Showing } from './window-document'
export { type Resizable, WindowState } from './window-state.svelte'
export const windowDocuments = () => import('./window-document')
export type Told = { [K in keyof Wires]: Wires[K] extends Chosen ? never : K }[keyof Wires]
export type Hear = <K extends Told>(wire: K, then: (said: Wires[K]) => void) => Promise<UnlistenFn>
type PageEvent = Extract<keyof Wires, `orden://${'web' | 'pass' | 'keyboard'}-${string}`>
const isOfAPage = (wire: keyof Wires): wire is PageEvent => /^orden:\/\/(?:web|pass|keyboard)-/.test(wire)
const waiting: (() => void)[] = []
let asking = false
async function heard<K extends keyof Wires>(wire: K, then: (said: Wires[K]) => void): Promise<UnlistenFn> {
  const { getCurrentWindow } = await import('@tauri-apps/api/window')
  return getCurrentWindow().listen(wire, ({ payload }: { payload: Wires[K] }) => {
    if (asking && isOfAPage(wire)) waiting.push(() => then(payload))
    else then(payload)
  })
}
export const hearHere: Hear = heard
export type PressTaken = (said: Chosen, later: boolean) => void
const takers = new Set<PressTaken>()
let hearing: Promise<UnlistenFn> | null = null
export async function hearPresses(later: (press: number) => Promise<boolean>, take: PressTaken): Promise<void> {
  takers.add(take)
  hearing ??= heard('orden://web-chosen', (said) => {
    asking = true
    void later(said.press).then((late) => {
      asking = false
      for (const one of takers) alone(() => one(said, late))
      goOn()
    })
  })
  await hearing
}
function goOn(): void {
  while (!asking) {
    const next = waiting.shift()
    if (!next) return
    alone(next)
  }
}
function alone(take: () => void): void {
  try {
    take()
  } catch (error) {
    reportError(error)
  }
}
type Bell = { [K in Told]: Wires[K] extends null ? K : never }[Told]
export async function hearThenTake(wire: Bell, take: () => unknown): Promise<UnlistenFn> {
  try {
    return await hearHere(wire, () => void take())
  } finally {
    take()
  }
}
