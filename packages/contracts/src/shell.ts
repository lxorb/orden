import type { AgentScope } from './agents'
import type { MenuMark } from './tab-kinds'

export type FileMark =
  | 'note'
  | 'folder'
  | 'canvas'
  | 'pages'
  | 'pdf'
  | 'picture'
  | 'file'
  | 'web'
  | 'terminal'
  | 'remote'
  | 'base'
  | 'chat'
  | 'key'
  | 'time'
  | 'settings'
  | 'import'
  | 'todos'
  | 'graph'
  | 'ask'
  | 'scratchpad'
  | 'history'
export type TabPanel = 'outline' | 'links'
export interface TabKindTraits {
  readonly words: boolean
  readonly extension: string | null
  readonly statusBar: boolean
  readonly mark: FileMark
  readonly liveMark: boolean
  readonly editor: boolean
  readonly takesDrops: boolean
  readonly takesKeys: boolean
  readonly ownBar: boolean
  readonly fileDocument: boolean
  readonly plane: boolean
  readonly exports: 'note' | 'canvas' | 'pages' | 'file' | 'none'
  readonly selection: 'words' | 'drawing' | 'terminal' | 'page' | null
  readonly outsideTitle: boolean
  readonly preview: 'reading' | 'scrollback' | 'photograph' | 'drawn' | 'picture' | 'mark'
  readonly panels: readonly TabPanel[]
  readonly asksToMove: boolean
  readonly single: boolean
  readonly turns: TabKind | null
}
export const TAB_KINDS = [
  'note',
  'graph',
  'pdf',
  'canvas',
  'pages',
  'web',
  'terminal',
  'view',
  'chat',
  'channel',
  'explorer',
  'pass',
  'time',
  'settings',
  'import',
  'waiting',
] as const
export type TabKind = (typeof TAB_KINDS)[number]
export const isTabKind = (value: unknown): value is TabKind =>
  typeof value === 'string' && (TAB_KINDS as readonly string[]).includes(value)
export type DialogAnswer = (write: boolean) => Promise<string | null>
export type Reach = (path: string) => boolean
export const EVERYWHERE: Reach = () => true
export const NOWHERE: Reach = () => false
export type ExportRun = (answer: DialogAnswer | undefined, reach?: Reach) => Promise<Error | null>
export type Touches = 'nothing' | 'note' | 'space' | 'note-and-space' | 'everywhere'
export type AgentsMay =
  'reader' | 'view' | 'new-note' | 'settings' | 'sharing' | Extract<AgentScope, 'notes.read' | 'notes.write' | 'tree'>
export interface Reaches {
  readonly touches: Touches
  readonly agents: AgentsMay
}
export interface CommandExtension extends Reaches {
  readonly id: string
  readonly label: string
  readonly icon?: MenuMark
  readonly hint?: string | undefined
  readonly also?: readonly string[]
  readonly byHand?: boolean
  readonly ownWindow?: boolean
  readonly checked?: boolean
  readonly danger?: boolean
  readonly disabled?: boolean
  readonly run: (answer?: DialogAnswer, reach?: Reach) => unknown
}
export type SettingsSectionId =
  | 'general'
  | 'space'
  | 'members'
  | 'editor'
  | 'kinds'
  | 'shortcuts'
  | 'appearance'
  | 'browser'
  | 'experimental'
  | 'ai'
  | 'opencode'
  | 'agents'
  | 'terminal'
  | 'account'
  | 'sync'
  | 'llm'
  | 'trash'
  | 'archived'
  | 'import'
export type SidebarPanelId = 'tree' | 'outline' | 'search' | 'tasks' | 'chats' | 'time' | 'links' | 'ask'
export type PanelSide = 'left' | 'right'
