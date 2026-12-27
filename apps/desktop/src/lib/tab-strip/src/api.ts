import { onceLoaded } from '@orden/contracts'
export {
  spaceDropping,
  stripMenus,
  tabCarrying,
  tabLetters,
  tabMenus,
  tabNumbers,
  tabOps,
  tabToSpace,
  tabUnloading,
} from './shell-parts'
export type { ClosingWidths } from './closing.svelte'
export { flushFirst } from './flush'
export { fitTabs, iconTabs, unloadTabs } from './icon-tabs.svelte'
export { default as Tabs } from './Tabs.svelte'
export const noteMenus = onceLoaded(() => import('./note-menu'))
