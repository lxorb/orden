export type { Preset } from './presets'
export {
  type AppContext,
  BY_ID,
  CATEGORIES,
  fromEditor,
  hearAgain,
  nameFor,
  offeredHere,
  runEntry,
  runnable,
  SHORTCUTS,
  type Shortcut,
  showTab,
} from './registry'
export { shortcuts } from './shortcuts.svelte'
export { hearKeys, heard, hearTaps } from './tapped'
export const shortcutPresets = () => import('./presets')
