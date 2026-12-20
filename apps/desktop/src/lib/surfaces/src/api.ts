import type { Component } from 'svelte'
import {
  type FindBarProps,
  type OpenHow,
  type SheetId,
  type SheetsPort,
  type SurfaceId,
  surfaceLoad,
} from '@orden/contracts'
import type { Tab } from '../../documents/src/api'
import type { NoteGraph } from '../../graph/src/api'
import { explorerOn } from '../../gates/src/api'
import { loadHistory } from '../../history/src/api'
import { loadIconPicker } from '../../icon-picker/src/api'
import { storedText } from '../../platform/src/api'
import { held, type Latched, latched } from '../../ui-kit/src/api'
import { loadSpaceMenu, loadSpacePicker, spaceSound } from '../../spaces/src/api'

type Loaded<T> = () => Promise<{ default: T }>
type Shown = Loaded<Component>
type TabShown = Loaded<Component<{ tab: Tab; focused: boolean }>>
type TabOnly = Loaded<Component<{ tab: Tab }>>
type Drawn = () => Promise<Component<{ tab: Tab; focused: boolean }>>
const from = (id: SurfaceId) => () => surfaceLoad(id)
export const canvasSurface = held(from('canvas') as TabShown)
export const graphSurface = held(
  from('graph') as Loaded<
    Component<{
      graph: NoteGraph
      current?: string | null
      whole?: boolean
      focused?: boolean
      onopen?: ((path: string, how: OpenHow) => void) | undefined
      onescape?: (() => void) | undefined
    }>
  >,
)
const viewSurface = held(from('view') as TabOnly)
export const tasksPanel = held(from('tasks') as Shown)
const todosBoard = held(from('todos') as Shown)
const chatSurface = held(from('channel') as TabOnly)
export const chatsPanel = held(from('chats') as Shown)
export const timePanel = held(from('time-panel') as Shown)
const timeSurface = held(from('time') as TabOnly)
const importSurface = held(from('import-tab') as TabOnly)
const pagesSurface = held(from('pages') as TabShown)
const webSurface = held(from('web') as TabShown)
const terminalSurface = held(from('terminal') as TabShown)
const explorerSurface = held(from('explorer') as TabShown)
const passSurface = held(from('pass') as TabShown)
export const passFill = held(from('pass-fill') as Loaded<Component<{ bubble: unknown }>>)
export const emptySurface = held(() => import('../../new-here/src/api').then((one) => one.loadNewHere()))
export const readingSurface = held(
  from('reading') as Loaded<
    Component<{ tab: Tab; focused: boolean; head?: (host: HTMLElement, tab: Tab) => () => void }>
  >,
)
export const lockScreen = held(() => import('../../sharing/src/api').then((one) => one.loadLockScreen()))
export const findBar = held(from('find-bar') as Loaded<Component<FindBarProps>>)
export const takeoverBar = held(from('takeover-bar') as Loaded<Component<{ id: string; reason: string }>>)
export const agentRows = held(
  from('agent-rows') as Loaded<Component<{ open: string | null; onopen: (agent: string) => void }>>,
)
export const agentSession = held(from('agent-session') as Loaded<Component<{ agent: string }>>)
export const searchPanel = held(
  from('search-panel') as Loaded<Component<{ ongoto?: ((line: number) => void) | undefined }>>,
)
export const phoneTabsBar = held(from('phone-tabs') as Loaded<Component<{ unread?: boolean }>>)
export const phoneYou = held(from('phone-you') as Shown)
export const settingsSurface = held(from('settings') as Loaded<Component<{ paged?: boolean; searching?: boolean }>>)
export const pagesNavigator = held(from('pages-navigator') as Shown)
export const linksPanel = held(
  from('links') as Loaded<
    Component<{
      ongoto?: ((line: number) => void) | undefined
      graph?: boolean
      depth?: number
      onlist?: (() => void) | undefined
    }>
  >,
)
export const askPanel = held(
  from('ask') as Loaded<Component<{ ongoto?: ((line: number) => void) | undefined; wide?: boolean; tab?: Tab }>>,
)
export const archiveSection = held(from('archive') as Shown)
export const noteHead = held(from('note-head') as Loaded<Component<{ paneId: string; path: string; kind: string }>>)
export const tabSurfaces = {
  graph: graphSurface,
  chat: askPanel,
  reading: readingSurface,
  todos: todosBoard as unknown as Drawn,
  settings: settingsSurface as unknown as Drawn,
  canvas: canvasSurface,
  pages: pagesSurface,
  pdf: pagesSurface,
  web: webSurface,
  terminal: terminalSurface,
  view: viewSurface,
  channel: chatSurface,
  explorer: explorerSurface,
  pass: passSurface,
  time: timeSurface,
  import: importSurface,
}
export type DrawnAs = keyof typeof tabSurfaces
export function drawnAs(tab: Pick<Tab, 'kind' | 'path' | 'reading'>): DrawnAs | null {
  if (tab.kind === 'note') return tab.reading ? 'reading' : null
  if (tab.kind === 'view' && tab.path === null) return 'todos'
  if (tab.kind === 'explorer' && !explorerOn()) return null
  if (tab.kind === 'chat' && !__AI__) return null
  return tab.kind
}
export const historySheet = latched(loadHistory)
export const exportSheet = latched(from('export') as Shown)
export const importSheet = latched(from('import') as Shown)
export const iconPicker = latched(loadIconPicker)
export const rewriteSheet = latched(from('rewrite') as Shown)
export const quickSheet = latched(from('quick-question') as Shown)
export const scratchpadCard = held(from('scratchpad-card') as Loaded<Component<{ docked?: boolean }>>)
export const recordingPill = latched(from('recording-pill') as Shown)
export const joinPending = latched(() => import('../../sharing/src/api').then((one) => one.loadJoinPending()), true)
export const renameNotice = latched(() => import('./RenameNotice.svelte'), true)
export const keysMovedNotice = latched(from('keys-moved') as Shown, true)
export const formerLeftNotice = latched(() => import('./FormerLeft.svelte'), true)
export const SANDBOX_DISMISSED = 'orden:sandbox-dismissed'
export const sandboxDue = (): boolean => storedText(SANDBOX_DISMISSED) !== __APP_VERSION__
export const sandboxNotice = latched(() => import('./SandboxOff.svelte'), true)
export const outsideNotice = latched(() => {
  return import('./OutsideFolder.svelte')
}, true)
export const CRASH_REPORTS = 'orden:crash-reports'
export const CRASHES_ASKED = 'orden:crash-reports-told'
export const crashAskDue = (): boolean => storedText(CRASHES_ASKED) === null && storedText(CRASH_REPORTS) === null
export const crashAsk = latched(from('crash-ask') as Shown, true)
export const undoToastNotice = latched(from('undo-toast') as Shown, true)
export const privateMark = held(from('private-mark') as Loaded<Component<{ large?: boolean }>>)
export const syncMark = latched(() => import('./SyncMark.svelte'), true)
export const spacePickerDialog = latched(loadSpacePicker)
export const tabOverviewLayer = latched(from('overview') as Shown)
export const hostPickerDialog = latched(from('host-picker') as Shown)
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
export const quickAddSheet = latched(from('quick-add') as Shown)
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
