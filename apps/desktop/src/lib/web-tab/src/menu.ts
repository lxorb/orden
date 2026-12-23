import History from 'lucide/dist/esm/icons/rotate-ccw-clock.mjs'
import Link from 'lucide/dist/esm/icons/link.mjs'
import LockOpen from 'lucide/dist/esm/icons/lock-open.mjs'
import Maximize from 'lucide/dist/esm/icons/maximize.mjs'
import Plus from 'lucide/dist/esm/icons/plus.mjs'
import Printer from 'lucide/dist/esm/icons/printer.mjs'
import Search from 'lucide/dist/esm/icons/search.mjs'
import Settings from 'lucide/dist/esm/icons/settings.mjs'
import Star from 'lucide/dist/esm/icons/star.mjs'
import TextSearch from 'lucide/dist/esm/icons/text-search.mjs'
import Trash from 'lucide/dist/esm/icons/trash-2.mjs'
import VenetianMask from 'lucide/dist/esm/icons/venetian-mask.mjs'
import ZoomIn from 'lucide/dist/esm/icons/zoom-in.mjs'
import ZoomOut from 'lucide/dist/esm/icons/zoom-out.mjs'
import { copyText } from '../../ui-controls/src/api'
import { DIVIDER, type MenuEntry } from '../../ui-kit/src/api'
import { shortcuts } from '../../shortcuts/src/api'
import { LOCK_MARK } from '../../sharing/src/api'
import { isWebAddress } from '@orden/scan/web-address'
import type { Page } from './pages.svelte'

export const ZOOMS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5]
const SMALLEST = ZOOMS[0] ?? 0.25
const LARGEST = ZOOMS[ZOOMS.length - 1] ?? 5
export function zoomed(from: number, up: boolean): number {
  const steps = up ? ZOOMS : [...ZOOMS].reverse()
  return steps.find((one) => (up ? one > from + 0.001 : one < from - 0.001)) ?? from
}
const MOST_STEPS = 12
export function trailSteps(urls: readonly string[], at: number, forward: boolean): { url: string; by: number }[] {
  const steps: { url: string; by: number }[] = []
  for (let by = 1; by <= MOST_STEPS; by++) {
    const url = urls[forward ? at + by : at - by]
    if (url === undefined) break
    steps.push({ url, by })
  }
  return steps
}
export function stepsTo(urls: readonly string[], at: number, url: string, place: number): number {
  const near = urls.reduce<number | null>((best, one, here) => {
    const nearer = best === null || Math.abs(here - place) < Math.abs(best - place)
    return one === url && nearer ? here : best
  }, null)
  return near === null ? 0 : near - at
}
export interface WebActions {
  newTab: () => void
  newPrivate?: (() => void) | undefined
  history: () => void
  clearData: () => void
  bookmarks: () => void
  zoom: (factor: number) => void
  fullScreen: () => void
  print: () => void
  find?: (() => void) | undefined
  lock?: { locked: boolean; run: () => void } | undefined
  settings: () => void
}
export function webRows(page: Page, zoom: number, actions: WebActions): MenuEntry[] {
  const url = page.url
  const has = url !== null && isWebAddress(url)
  return [
    { label: 'New tab', icon: Plus, run: actions.newTab },
    ...(actions.newPrivate
      ? [
          {
            label: 'New private tab',
            icon: VenetianMask,
            hint: shortcuts.hint('app.new-private'),
            run: actions.newPrivate,
          },
        ]
      : []),
    DIVIDER,
    { label: 'History', icon: History, hint: shortcuts.hint('web.history'), run: actions.history },
    { label: 'Essentials', icon: Star, run: actions.bookmarks },
    {
      label: 'Delete browsing data…',
      icon: Trash,
      hint: shortcuts.hint('web.clear-data'),
      run: actions.clearData,
    },
    DIVIDER,
    {
      label: 'Zoom out',
      icon: ZoomOut,
      disabled: !has || zoom <= SMALLEST,
      keep: true,
      run: () => actions.zoom(zoomed(zoom, false)),
    },
    {
      label: `${Math.round(zoom * 100)}%`,
      icon: Search,
      disabled: !has,
      keep: true,
      run: () => actions.zoom(1),
    },
    {
      label: 'Zoom in',
      icon: ZoomIn,
      disabled: !has || zoom >= LARGEST,
      keep: true,
      run: () => actions.zoom(zoomed(zoom, true)),
    },
    { label: 'Full screen', icon: Maximize, run: actions.fullScreen },
    DIVIDER,
    { label: 'Print…', icon: Printer, disabled: !has, run: actions.print },
    ...(actions.find
      ? [{ label: 'Find', icon: TextSearch, hint: shortcuts.hint('edit.find'), disabled: !has, run: actions.find }]
      : []),
    DIVIDER,
    {
      label: 'Copy link',
      icon: Link,
      disabled: !has,
      run: () => {
        if (url !== null) void copyText(url)
      },
    },
    ...(actions.lock
      ? [
          actions.lock.locked
            ? { label: 'Unlock page', icon: LOCK_MARK, keep: true, run: actions.lock.run }
            : { label: 'Lock page', icon: LockOpen, keep: true, run: actions.lock.run },
        ]
      : []),
    DIVIDER,
    { label: 'Settings', icon: Settings, run: actions.settings },
  ]
}
