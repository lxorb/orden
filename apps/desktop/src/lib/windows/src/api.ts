import type { UnlistenFn } from '@tauri-apps/api/event'
import type { Wires } from '../../crate/src/api'

export { type Anchor, anchorAt, anchored, autoScrollBy, Heights, slotsFor } from './heights'
export { LongList, measuredRow, type Place, scrollerOf, tokenFloor, tokenRow } from './long-list.svelte'
export type { Showing } from './window-document'
export { type Resizable, WindowState } from './window-state.svelte'
export const windowDocuments = () => import('./window-document')
export type Told = keyof Wires
export type Hear = <K extends Told>(wire: K, then: (said: Wires[K]) => void) => Promise<UnlistenFn>
export const hearHere: Hear = async (wire, then) => {
  const { getCurrentWindow } = await import('@tauri-apps/api/window')
  return getCurrentWindow().listen(wire, ({ payload }: { payload: Wires[typeof wire] }) => then(payload))
}
type Bell = { [K in Told]: Wires[K] extends null ? K : never }[Told]
export async function hearThenTake(wire: Bell, take: () => unknown): Promise<UnlistenFn> {
  try {
    return await hearHere(wire, () => void take())
  } finally {
    take()
  }
}
