import type { CommandExtension } from './shell'

export type TabSurfaceId =
  'canvas' | 'channel' | 'explorer' | 'import-tab' | 'pages' | 'pass' | 'terminal' | 'time' | 'view' | 'web'
interface FindFlags {
  caseSensitive: boolean
  regexp: boolean
  wholeWord: boolean
}
export interface FindBarProps {
  asked: object | null
  query: string
  count: number
  current: number
  capped?: boolean
  slow?: boolean
  unread?: boolean
  flags?: FindFlags | undefined
  onflags?: ((flags: FindFlags) => void) | undefined
  marking?: boolean | undefined
  onmarking?: ((on: boolean) => void) | undefined
  floating?: boolean
  replacing?: boolean
  replacement?: string
  onreplacing?: ((open: boolean) => void) | undefined
  onreplacement?: ((typed: string) => void) | undefined
  onreplace?: (() => void) | undefined
  onreplaceall?: (() => void) | undefined
  onstep: (by: number) => void
  onselectall?: (() => void) | undefined
  onkeyboard?: (() => void) | undefined
  onclose: () => void
  onquery: (typed: string) => void
}
export const OUTSIDE_FOLDER = 'orden:outside-folder'
export type SheetId =
  | 'export'
  | 'host-picker'
  | 'import'
  | 'overview'
  | 'quick-question'
  | 'recording-pill'
  | 'rewrite'
  | 'space-picker'
  | 'space-sound'
  | 'sync-mark'
  | 'undo-toast'
export interface SheetsPort {
  ask(id: SheetId): Promise<void>
}
export interface QuickAddPrefill {
  text?: string
  description?: string
}
interface QuickAddPort {
  show(prefill?: QuickAddPrefill): void
}
interface IconChoicePort {
  pass(worn: string | null, take: (icon: string | null) => void): void
}
export interface KeySeen {
  key: string
  code?: string | undefined
  ctrlKey?: boolean | undefined
  metaKey?: boolean | undefined
  altKey?: boolean | undefined
  shiftKey?: boolean | undefined
  keyCode?: number | undefined
}
interface KeysPort {
  pressed(id: string, event: KeySeen): boolean
  hint(id: string): string | undefined
}
interface NoticePort {
  say(words: string): void
}
interface ShellFocusPort {
  editor(): boolean
  shown(): boolean
  inApp(has: boolean): void
}
export type Unlocked = 'app' | 'names' | 'asks' | 'chat' | 'outside'
export type Source = Unlocked | 'pass' | { readonly note: { readonly path: string | null } } | { readonly path: string }
export interface LargePicture {
  readonly name: string
  readonly url: string | null
  readonly preview?: string | null
  readonly film?: boolean
  readonly save?: (event?: { preventDefault(): void; readonly currentTarget: unknown }) => void
}
interface LargePicturePort {
  show(source: Source, pictures: readonly LargePicture[], start: number): () => void
}
interface AppCommandsPort {
  rows(view: object | undefined): Promise<readonly CommandExtension[]>
}
export interface SurfacePorts {
  readonly 'commands.app': AppCommandsPort
  readonly search: SearchPort
  readonly 'lock.note': (path: string) => 'none' | 'open' | 'shut'
  readonly 'lock.pass': () => boolean
  readonly 'shell.card': (source: Source, close: () => void) => () => void
  readonly 'shell.focus': ShellFocusPort
  readonly 'shell.notice': NoticePort
  readonly 'shell.sheets': SheetsPort
  readonly 'quick-add.show': QuickAddPort
  readonly 'icons.choice': IconChoicePort
  readonly 'pictures.large': LargePicturePort
  readonly keys: KeysPort
}
const loads = new Map<string, () => Promise<unknown>>()
function loaded(id: string): Promise<unknown> {
  return loads.get(id)?.() ?? Promise.reject(new Error(`no module has registered the surface '${id}'`))
}
export function surfaceRegistry<Drawn extends object>() {
  return {
    register: (given: { [Id in keyof Drawn]?: () => Promise<{ default: Drawn[Id] }> }): (() => void) => {
      const held = Object.entries(given) as [string, () => Promise<unknown>][]
      for (const [id, load] of held) loads.set(id, load)
      return () => {
        for (const [id, load] of held) if (loads.get(id) === load) loads.delete(id)
      }
    },
    load: <Id extends keyof Drawn & string>(id: Id) => loaded(id) as Promise<{ default: Drawn[Id] }>,
  }
}
export const surfaceLoad = (id: TabSurfaceId): Promise<unknown> => loaded(id)
interface SearchHit {
  path: string
  name: string
  line: number
  page?: number
  tab?: string
  text: string
  ranges: { from: number; to: number }[]
  bare?: boolean
  score?: number
}
export type SearchSort = 'relevance' | 'name' | 'modified' | 'created'
export interface SearchOrdering {
  sort: SearchSort
  descending: boolean
}
export interface SearchPanel {
  readonly running: boolean
  readonly ended: 'whole' | 'unread' | 'slow'
  readonly hits: readonly SearchHit[]
  readonly ordering: SearchOrdering
  ask(text: string): void
  setSort(sort: SearchSort): void
}
interface SearchPort {
  readonly panel: SearchPanel
  show(text: string): void
  fromView(view: object | undefined): void
}
