import type { Component } from 'svelte'
import {
  type FindBarProps,
  type OpenHow,
  type SheetId,
  type SheetsPort,
  surfaceRegistry,
  type TabSurfaceId,
} from '@orden/contracts'
import type { Tab } from '../../documents/src/api'
import type { NoteGraph } from '../../graph/src/api'
import { explorerOn } from '../../gates/src/api'
import { loadHistory } from '../../history/src/api'
import { loadIconPicker } from '../../icon-picker/src/api'
import { storedText } from '../../platform/src/api'
import { held, type IconNode, type Latched, latched } from '../../ui-kit/src/api'
import { loadSpaceMenu, loadSpacePicker, spaceSound } from '../../spaces/src/api'

export interface SurfaceProps {
  tab: Tab
  focused: boolean
  shown?: boolean
}
interface Goes {
  ongoto?: ((line: number) => void) | undefined
}
interface HeadRow {
  icon: IconNode
  label: string
  checked?: boolean
  toggles?: boolean
  run: () => void
}
interface Drawn extends Record<TabSurfaceId, Component<SurfaceProps>> {
  'agent-rows': Component<{ open: string | null; onopen: (agent: string) => void }>
  'agent-session': Component<{ agent: string }>
  archive: Component
  ask: Component<Goes & { wide?: boolean; tab?: Tab; onretry?: () => void }>
  'chat-links': Component<{ path: string }>
  chats: Component
  'crash-ask': Component
  export: Component
  'find-bar': Component<FindBarProps>
  graph: Component<{
    graph: NoteGraph
    current?: string | null
    whole?: boolean
    focused?: boolean
    onopen?: ((path: string, how: OpenHow) => void) | undefined
    onescape?: (() => void) | undefined
  }>
  'host-picker': Component
  import: Component
  'keys-moved': Component
  links: Component<Goes & { graph?: boolean; depth?: number; onlist?: (() => void) | undefined }>
  'note-head': Component<{ paneId: string; path: string; kind: string }>
  'note-head-rows': (
    path: string,
    kind: string,
    at: { paneId: string; typed: boolean },
    done: (run: () => void) => () => void,
  ) => HeadRow[]
  overview: Component
  'pages-navigator': Component
  'pass-fill': Component<{ tab: string }>
  'phone-tabs': Component<{ unread?: boolean }>
  'phone-you': Component
  'private-mark': Component<{ large?: boolean }>
  'quick-add': Component
  'quick-question': Component
  reading: Component<{ tab: Tab; focused: boolean; head?: (host: HTMLElement, tab: Tab) => () => void }>
  'recording-pill': Component
  rewrite: Component
  'scratchpad-card': Component<{ docked?: boolean }>
  'search-panel': Component<Goes>
  settings: Component<{ paged?: boolean; searching?: boolean }>
  'takeover-bar': Component<{ id: string; reason: string }>
  tasks: Component
  'time-panel': Component
  todos: Component
  'undo-toast': Component
}
const registry = surfaceRegistry<Drawn>()
export const registerSurfaces = registry.register
const from =
  <Id extends keyof Drawn>(id: Id) =>
  () =>
    registry.load(id)
export const canvasSurface = held(from('canvas'))
export const graphSurface = held(from('graph'))
export const tasksPanel = held(from('tasks'))
export const chatsPanel = held(from('chats'))
export const chatLinks = held(from('chat-links'))
export const timePanel = held(from('time-panel'))
const pagesSurface = held(from('pages'))
export const passFill = held(from('pass-fill'))
export const emptySurface = held(() => import('../../new-here/src/api').then((one) => one.loadNewHere()))
export const readingSurface = held(from('reading'))
export const lockScreen = held(() => import('../../sharing/src/api').then((one) => one.loadLockScreen()))
export const findBar = held(from('find-bar'))
export const takeoverBar = held(from('takeover-bar'))
export const agentRows = held(from('agent-rows'))
export const agentSession = held(from('agent-session'))
export const searchPanel = held(from('search-panel'))
export const phoneTabsBar = held(from('phone-tabs'))
export const phoneYou = held(from('phone-you'))
export const settingsSurface = held(from('settings'))
export const pagesNavigator = held(from('pages-navigator'))
export const linksPanel = held(from('links'))
export const askPanel = held(from('ask'))
export const archiveSection = held(from('archive'))
export const noteHead = held(from('note-head'))
export const noteHeadRows = held(from('note-head-rows'))
const shaped = {
  canvas: canvasSurface,
  pages: pagesSurface,
  pdf: pagesSurface,
  web: held(from('web')),
  terminal: held(from('terminal')),
  view: held(from('view')),
  channel: held(from('channel')),
  explorer: held(from('explorer')),
  pass: held(from('pass')),
  time: held(from('time')),
  import: held(from('import-tab')),
}
export const tabSurfaces = {
  graph: graphSurface,
  chat: askPanel,
  reading: readingSurface,
  todos: held(from('todos')),
  settings: settingsSurface,
  ...shaped,
}
export type DrawnAs = keyof typeof tabSurfaces
export function drawnAs(tab: Pick<Tab, 'kind' | 'path' | 'reading'>): DrawnAs | null {
  if (tab.kind === 'waiting') return null
  if (tab.kind === 'note') return tab.reading ? 'reading' : null
  if (tab.kind === 'view' && tab.path === null) return 'todos'
  if (tab.kind === 'explorer' && !explorerOn()) return null
  if (tab.kind === 'chat' && !__AI__) return null
  return tab.kind
}
export const historySheet = latched(loadHistory)
export const exportSheet = latched(from('export'))
export const importSheet = latched(from('import'))
export const iconPicker = latched(loadIconPicker)
export const rewriteSheet = latched(from('rewrite'))
export const quickSheet = latched(from('quick-question'))
export const scratchpadCard = held(from('scratchpad-card'))
export const recordingPill = latched(from('recording-pill'), false, false)
export const joinPending = latched(() => import('../../sharing/src/api').then((one) => one.loadJoinPending()), true)
export const renameNotice = latched(() => import('./RenameNotice.svelte'), true)
export const keysMovedNotice = latched(from('keys-moved'), true)
export const formerLeftNotice = latched(() => import('./FormerLeft.svelte'), true)
export const SANDBOX_DISMISSED = 'orden:sandbox-dismissed'
export const sandboxDue = (): boolean => storedText(SANDBOX_DISMISSED) !== __APP_VERSION__
export const sandboxNotice = latched(() => import('./SandboxOff.svelte'), true)
export const outsideNotice = latched(() => import('./OutsideFolder.svelte'), true)
export const CRASH_REPORTS = 'orden:crash-reports'
export const CRASHES_ASKED = 'orden:crash-reports-told'
export const crashAskDue = (): boolean => storedText(CRASHES_ASKED) === null && storedText(CRASH_REPORTS) === null
export const crashAsk = latched(from('crash-ask'), true)
export const undoToastNotice = latched(from('undo-toast'), true)
export const privateMark = held(from('private-mark'))
export const syncMark = latched(() => import('./SyncMark.svelte'), true)
export const spacePickerDialog = latched(loadSpacePicker)
export const tabOverviewLayer = latched(from('overview'))
export const hostPickerDialog = latched(from('host-picker'))
export const spacesMenu = held(loadSpaceMenu)
export const promptSheet = latched(() => import('./PromptSheet.svelte'))
export const contextMenu = latched(() => import('../../context-menu/src/api').then((one) => one.loadContextMenu()))
export const formatBar = latched(() => import('./FormatBar.svelte'), true)
export const signInSheet = latched(() => import('../../accounts-ui/src/api').then((one) => ({ default: one.SignIn })))
export const joinSheet = latched(() => import('../../sharing/src/api').then((one) => one.loadJoinSheet()))
export const feedbackSheet = latched(() => import('./FeedbackSheet.svelte'))
export function showFeedback(): void {
  void import('../../feedback/src/api').then(({ feedback }) => {
    feedback.show()
    void feedbackSheet.ask()
  })
}
export const quickAddSheet = latched(from('quick-add'))
export const fillBar = held(() => import('../../tab-fill/src/api').then((one) => one.loadFillBar()))
export const fullscreenWayOut = held(() => import('./FullscreenLeave.svelte'))
export const sharedFolder = held(() => import('../../spaces/src/api').then((one) => one.loadSharedFolder()))
export const sharedSidebar = held(() => import('../../spaces/src/api').then((one) => one.loadSharedSidebar()))
export const guestCorner = held(() => import('../../collab/src/api').then((one) => one.loadGuestCorner()))
const SHEETS: Readonly<Record<SheetId, Latched<unknown>>> = {
  export: exportSheet,
  'host-picker': hostPickerDialog,
  import: importSheet,
  overview: tabOverviewLayer,
  'quick-question': quickSheet,
  'recording-pill': recordingPill,
  rewrite: rewriteSheet,
  'space-picker': spacePickerDialog,
  'space-sound': spaceSound,
  'sync-mark': syncMark,
  'undo-toast': undoToastNotice,
}
export const sheets: SheetsPort = {
  ask: (id) => SHEETS[id].ask().then(() => undefined),
}
