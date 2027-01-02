export * as panels from './panels'
export type { Panel, PanelSide, PhoneTab, Shown, Sides } from './panels'
export {
  arrivingWith,
  type ClosedTab,
  type Draft,
  frameDraft,
  frameOf,
  isPanel,
  type Layout,
  type PaneDraft,
  panesOf,
  readDraft,
  readLayout,
  readSession,
  type Session,
  unlent,
  withNewPanes,
} from './session'
export { ClosedTabs, type LeftTab, tabMoved, wordless } from './closed.svelte'
export { Layouts } from './layouts.svelte'
export { placeIn, Places } from './positions'
export const loadSlots = () => import('./slot')
export type { SessionKey } from './slot'
export const loadSessionsLeft = () => import('./sessions-left')
export const loadUnwritten = () => import('./unwritten')
export const loadWritten = () => import('./written')
export const parts = () =>
  Promise.all([
    import('./sessions-left'),
    import('./slot'),
    import('./unwritten'),
    import('./written'),
    import('@orden/markdown/canvas-merge'),
  ])
