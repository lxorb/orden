import type { SidebarPart } from '@orden/contracts'
import { inSide, scratchFromDrawer } from './is.svelte'

export { PAD_NOTE as SCRATCHPAD } from '../../platform/src/api'
export { closeScratchpad, isScratchpad, padTab, scratchFromDrawer, shown, toggleScratchpad } from './is.svelte'
export const pad = () => import('./pad').then((one) => one.scratchpad)
export const scratchpadHits: typeof import('./hits').scratchpadHits = (...args) =>
  import('./hits').then((one) => one.scratchpadHits(...args))
export const wakeScratchpad = () => import('./start.svelte').then(() => undefined)
export const loadScratchpadCard = () => import('./ScratchpadCard.svelte')
export const scratchpadPart: SidebarPart = {
  id: 'scratchpad',
  open: inSide,
  toggle: scratchFromDrawer,
  toTab: () => pad().then((one) => one.asNote()),
}
export const parts = () => Promise.all([import('./hits'), import('./pad'), import('./start.svelte')])
