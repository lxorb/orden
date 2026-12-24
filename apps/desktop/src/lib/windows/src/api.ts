import type { UnlistenFn } from '@tauri-apps/api/event'
import type { Wires } from '../../crate/src/api'

export {
  autoScrollBy,
  type Fold,
  heightOf,
  indexAt,
  listHeight,
  offsetOf,
  type Place,
  type Rows,
  scrollerOf,
  slotsFor,
  windowFor,
} from './row-window'
export { ListView, measuredRow, tokenFloor, tokenRow } from './row-window.svelte'
export type { Showing } from './window-document'
export { type Resizable, WindowState } from './window-state.svelte'
export const windowDocuments = () => import('./window-document')
export type Hear = <K extends keyof Wires>(wire: K, then: (said: Wires[K]) => void) => Promise<UnlistenFn>
export const hearHere: Hear = async (wire, then) => {
  const { getCurrentWindow } = await import('@tauri-apps/api/window')
  return getCurrentWindow().listen(wire, (event: { payload: Parameters<typeof then>[0] }) => then(event.payload))
}
type Bell = { [K in keyof Wires]: Wires[K] extends null ? K : never }[keyof Wires]
export async function hearThenTake(wire: Bell, take: () => unknown): Promise<UnlistenFn> {
  try {
    return await hearHere(wire, () => void take())
  } finally {
    take()
  }
}
