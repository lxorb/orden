import type { Entry } from '@orden/contracts'
import type { NoteDoc, Tab } from '../../documents/src/api'
import type { FileAction, Outside } from '../../file-undo/src/api'
import type { workspace } from './workspace.svelte'

export type Workspace = typeof workspace
type Archiving = Extract<FileAction, { kind: 'archive' | 'unarchive' }>
interface RowsCopied {
  readonly idsLeftOut: (into: string) => Promise<((path: string, text: string) => string | null) | null>
}
interface PaperFollowing {
  readonly paperMoved: (from: string, to: string) => void
  readonly paperGone: (path: string) => void
}
interface PaperSheets {
  readonly paperRewritten: (path: string) => void
  readonly papersCaughtUp: (root: string) => void
  readonly sheetArrived: (path: string) => void
}
interface PdfPages {
  readonly heldBy: (path: string, root: string | null) => Promise<string | null>
  readonly asItself: (path: string) => Promise<string>
  readonly asPageNote: (
    path: string,
    root: string | null,
    move: (from: string, to: string) => Promise<void>,
  ) => Promise<string>
  readonly adoptBeside: (
    path: string,
    root: string | null,
    move: (from: string, to: string) => Promise<void>,
  ) => Promise<boolean>
  readonly draftPdf: (ws: Workspace, from: string) => Promise<Tab | null>
  readonly keepPaper: (ws: Workspace, note: NoteDoc, path: string) => Promise<void>
}
interface WebSites {
  readonly openElsewhere: (path: string, show: boolean) => Promise<boolean>
  readonly asShortcut: (ws: Workspace, path: string) => Promise<string | null>
  readonly convertWebsites: (ws: Workspace) => Promise<number>
  readonly webUrlOf: (text: string | null) => Promise<string | null>
  readonly newSite: (ws: Workspace, dir: string, named?: string) => Promise<string | null>
  readonly aimed: (ws: Workspace, tab: Tab, url: string) => Promise<void>
  readonly zoomStep: (tab: string, step: 'in' | 'out' | 'reset') => Promise<void>
}
interface WebData {
  readonly storeOf: (own: string) => string
  readonly freshOwn: () => string
  readonly copyingOut: <T>(own: string, copy: () => Promise<T>) => Promise<T>
}
interface Scratchpad {
  readonly on: boolean
  readonly holds: (path: string) => boolean
  readonly open: () => Promise<void>
  readonly show: (take?: boolean) => void
  readonly hide: () => void
}
export interface WorkspaceServices {
  readonly scratchpad: Scratchpad
  readonly askPlace: (tab: string, saved: () => void) => void
  readonly beginSetup: () => void
  readonly warmSearch: (root: string) => Promise<void>
  readonly showArchive: (path: string) => void
  readonly archiveAgain: (action: Archiving) => Promise<void>
  readonly undoOutside: (steps: readonly Outside[]) => Promise<Outside[]>
  readonly redoOutside: (steps: readonly Outside[]) => Promise<Outside[]>
  readonly explorerStep: (tab: Tab, by: -1 | 1) => Promise<void>
  readonly mayEnd: (closing: readonly Tab[], every?: readonly Tab[]) => Promise<(() => void) | null>
  readonly terminalMoved: (doc: string, from: string | null, to: string) => Promise<void>
  readonly rowsCopied: () => Promise<RowsCopied>
  readonly chatsCarried: (path: string, folder: string) => Promise<() => Promise<void>>
  readonly mayCarryBetween: (from: string, to: string) => boolean
  readonly papers: () => Promise<PaperFollowing>
  readonly readPapers: (root: string, files: readonly Entry[]) => Promise<void>
  readonly sheets: () => Promise<PaperSheets>
  readonly pdfPages: () => Promise<PdfPages>
  readonly sites: WebSites
  readonly webData: () => Promise<WebData>
}
const none = () => Promise.resolve()
const missing = () => Promise.reject(new Error('not served'))
let served: WorkspaceServices = {
  scratchpad: {
    on: false,
    holds: () => false,
    open: none,
    show: () => undefined,
    hide: () => undefined,
  },
  askPlace: () => undefined,
  beginSetup: () => undefined,
  warmSearch: none,
  showArchive: () => undefined,
  archiveAgain: none,
  undoOutside: () => Promise.resolve([]),
  redoOutside: () => Promise.resolve([]),
  explorerStep: none,
  mayEnd: () => Promise.resolve(() => undefined),
  terminalMoved: none,
  rowsCopied: () => Promise.resolve({ idsLeftOut: () => Promise.resolve(null) }),
  chatsCarried: () => Promise.resolve(none),
  mayCarryBetween: () => true,
  papers: () => Promise.resolve({ paperMoved: () => undefined, paperGone: () => undefined }),
  readPapers: none,
  sheets: () =>
    Promise.resolve({
      paperRewritten: () => undefined,
      papersCaughtUp: () => undefined,
      sheetArrived: () => undefined,
    }),
  pdfPages: missing,
  sites: {
    openElsewhere: () => Promise.resolve(false),
    asShortcut: () => Promise.resolve(null),
    convertWebsites: () => Promise.resolve(0),
    webUrlOf: () => Promise.resolve(null),
    newSite: missing,
    aimed: none,
    zoomStep: none,
  },
  webData: missing,
}
export function serveWorkspace(part: Partial<WorkspaceServices>): void {
  served = { ...served, ...part }
}
export const services = (): WorkspaceServices => served
export const scratchpadOn = (): boolean => served.scratchpad.on
export const inPadTab = ({ path }: { readonly path: string | null }): boolean =>
  !scratchpadOn() && path !== null && served.scratchpad.holds(path)
