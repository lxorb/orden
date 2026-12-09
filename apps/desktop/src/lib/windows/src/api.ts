import type { Event, UnlistenFn } from '@tauri-apps/api/event'
export {
  autoScrollBy,
  type Fold,
  heightOf,
  indexAt,
  listHeight,
  offsetOf,
  type Place,
  type Rows,
  type RowWindow,
  scrollerOf,
  slotsFor,
  windowFor,
} from './row-window'
export { ListView, measuredRow, tokenFloor, tokenRow } from './row-window.svelte'
export type { Showing, WindowDocument } from './window-document'
export { FULL_SCREEN_TURNED, type Resizable, WindowState } from './window-state.svelte'
export const windowDocuments = () => import('./window-document')
export const elsewhere: {
  hear: ((event: string, then: (event: Event<unknown>) => void) => Promise<UnlistenFn>) | null
} = { hear: null }
export async function hearHere<T>(event: string, then: (event: Event<T>) => void): Promise<UnlistenFn> {
  const { getCurrentWindow } = await import('@tauri-apps/api/window')
  const heard = getCurrentWindow().listen<T>(event, then)
  if (!elsewhere.hear || !event.startsWith('orden://web-')) return heard
  const [native, shell] = await Promise.all([heard, elsewhere.hear(event, then as (event: Event<unknown>) => void)])
  return () => {
    native()
    shell()
  }
}
