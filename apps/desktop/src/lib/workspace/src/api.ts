import { onceLoaded } from '@orden/contracts'
import { nameOf, shownName } from '../../platform/src/api'
export {
  type Entry,
  type Heading,
  type Naming,
  type NewKind,
  type NoteDoc,
  paletteWords,
  SHARED_TO_READ,
  type Space,
  type Tab,
  type TabKind,
  tabOverview,
  toggleTabOverview,
  workspace,
} from './workspace.svelte'
export { agentMarks, type TabAct, type Worn } from './agent-marks.svelte'
export { dropOnList, fileClipboard, listMotion, moving } from './list-landing.svelte'
export { keptCoverOf, setCoverPosition } from './kept-cover'
export {
  carvable,
  type HoldsNotes,
  type Keeping,
  mergeable,
  noteText,
  replaceInNotes,
  writeNoteText,
  notWritten,
  writeUnasked,
} from './note-text'
export const fileAsking = () => import('./asking')
export const spaceMoving = () => import('./moving-space')
export const spaceSets = () => import('./sets.svelte')
export const essentials = onceLoaded(() => import('./essentials.svelte'))
export const spaceChanges = () => import('./space-changes')
export const spaceFolder = () => import('./space-folder')
export const fileUndoing = () => import('./undoing')
export { failed, unread } from './notices.svelte'
export const firstVisiting = () => import('./first-visit.svelte')
export const loadUndoToast = () => import('./UndoToast.svelte')
export { keyboard, pageInFront } from './keyboard.svelte'
export {
  cycleTab,
  editorTakes,
  focusEditor,
  focusShown,
  focusList,
  intoSide,
  movePane,
  openAgentSession,
  openSpaces,
  revealPanel,
  stepRegionFocus,
  tabCycle,
} from './focus'
export { type Dropped, landingOver, landsAt, type Place, placeAt } from './landing'
export { hasStatusBar } from './regions'
export { followHref, followNote, followNoteFrom, MIDDLE, openHref, openOutside, opensLink, webHref } from './open-link'
export { alone, swipeOpens } from './alone.svelte'
export { filesUnder } from './space-files.svelte'
export { claimsGesture, drawer, isFinger, rightDrawer } from './drawer.svelte'
export const drawerFollowing = () => import('./drawer-follow')
export { writeNew } from './write-new'
export { onTwist, treeStep, TREE_MOVES } from '../../ui-kit/src/api'
export { inPadTab, scratchpadOn } from './services'
export type { Across } from './across'
export const acrossStarting = () => import('./across')
export const blankTabs = () => import('./blank-tabs.svelte')
export const outsideHearing = () => import('./outside.svelte')
export { howFor, linkAsk, middleOpens, type Press, type TabAsk, tabAsk } from './new-tab'
export {
  accountAddress,
  fileInto,
  imageInto,
  keepPicture,
  storeBeside,
  storeImage,
  storing,
  uploadsPictures,
} from './assets'
export type { FoundPicture } from './pictures-found'
export const picturesFound = () => import('./pictures-found')
export { pull, pullable, REACH } from './pull.svelte'
export const paneMoves = onceLoaded(() => import('./pane-moves'))
export const noteCovers = onceLoaded(() => import('./note-cover'))
export const featureGates = () => import('./feature-gate.svelte')
export const refreshing = () => import('./refresh')
export const closing = () => import('./closing')
export const titleOf = (path: string): string => shownName(nameOf(path))
export const parts = () => import('./parts').then((one) => one.fetched())
