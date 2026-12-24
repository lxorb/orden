import { type FileMark, portOf, runCommand, webPages } from '@orden/contracts'
import type { IconNode } from 'lucide'
import { hiddenKinds, type KindName, kindsHere } from '../../gates/src/api'
import { chorded, imeTook, type Keystroke, type MenuEntry } from '../../ui-kit/src/api'
import { workspace } from '../../workspace/src/api'

const LINE_TITLES = { notes: 'Notes', terminals: 'Terminals', browser: 'Browser', apps: 'Apps' }
type KindLine = keyof typeof LINE_TITLES
export const lineTitle = (line: KindLine): string => LINE_TITLES[line]
interface Kind {
  name: string
  label: string
  former?: string[]
  line: KindLine
  mark: FileMark
  icon?: IconNode
  letter: string
  make: (paneId?: string) => unknown
  others?: (start: (make: () => unknown) => void) => Promise<MenuEntry[]> | undefined
  paintedApart?: boolean
  ready?: () => unknown
}
export interface NewKindRow extends Kind {
  kind: KindName
}
const making = () => {
  const found = portOf('terminal.making')
  return found.ok ? found.value : null
}
const ONLINE: IconNode = [
  ['path', { d: 'M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z' }],
  ['path', { d: 'm7.5 11.5 2 1.75-2 1.75' }],
  ['path', { d: 'M12 15h3' }],
]
const ROWS: Record<KindName, Kind> = {
  note: {
    name: 'Note',
    label: 'New note',
    line: 'notes',
    mark: 'note',
    letter: 'n',
    make: () => workspace.openBlank(),
  },
  canvas: {
    name: 'Canvas',
    label: 'New canvas',
    line: 'notes',
    mark: 'canvas',
    letter: 'c',
    make: () => workspace.newCanvas(),
  },
  pages: {
    name: 'Notebook',
    label: 'New notebook',
    former: ['page note', 'page notes'],
    line: 'notes',
    mark: 'pages',
    letter: 'p',
    make: () => workspace.newPages(),
  },
  explorer: {
    name: 'File explorer',
    label: 'File explorer',
    line: 'apps',
    mark: 'folder',
    letter: 'f',
    make: () => runCommand('app.explorer'),
  },
  pass: {
    name: 'Pass',
    label: 'Pass',
    line: 'apps',
    mark: 'key',
    letter: 'k',
    make: () => runCommand('pass.open'),
  },
  terminal: {
    name: 'Terminal',
    label: 'New terminal',
    line: 'terminals',
    mark: 'terminal',
    letter: 'r',
    make: () => making()?.open(),
    others: (start) => making()?.shells((shell) => start(() => making()?.open(shell))),
    ready: () => making()?.warm(),
  },
  remote: {
    name: 'Remote',
    label: 'Remote',
    line: 'terminals',
    mark: 'remote',
    letter: 's',
    make: (paneId) => making()?.pickHost(paneId),
  },
  online: {
    name: 'Online terminal',
    label: 'Online terminal',
    line: 'terminals',
    mark: 'terminal',
    icon: ONLINE,
    letter: 'o',
    make: () => making()?.online(),
  },
  web: {
    name: 'Web page',
    label: 'New web page',
    former: ['web note', 'web notes'],
    line: 'browser',
    mark: 'web',
    paintedApart: true,
    letter: 'w',
    make: async () => {
      const home = await webPages().searchHome()
      if (home) workspace.openPage(home)
    },
  },
  private: {
    name: 'Private tab',
    label: 'New private tab',
    line: 'browser',
    mark: 'web',
    paintedApart: true,
    letter: 'i',
    make: () => workspace.openWebsite(true),
  },
}
export const KINDS = Object.keys(ROWS) as KindName[]
export const kindName = (kind: KindName): string => ROWS[kind].name
export const kindLabel = (kind: KindName): string => ROWS[kind].label
export const formerNames = (kind: KindName): string[] => ROWS[kind].former ?? []
export function newKinds(): NewKindRow[] {
  return kindsHere().map((kind) => ({ kind, ...ROWS[kind] }))
}
export function offeredKinds(): NewKindRow[] {
  const shown = hiddenKinds.shown
  return newKinds().filter((one) => shown.includes(one.kind))
}
export function kindLines(kinds: readonly NewKindRow[]): NewKindRow[][] {
  const lines = Object.keys(LINE_TITLES).map((line) => kinds.filter((one) => one.line === line))
  return lines.filter((line) => line.length > 0)
}
export const MOST_SLOTS = 3
export type Slot = readonly [NewKindRow, ...NewKindRow[]]
export function slotsOf(kinds: readonly NewKindRow[]): Slot[] {
  const lines = kindLines(kinds)
  const last = MOST_SLOTS - 1
  return [...lines.slice(0, last), lines.slice(last).flat()].filter((one): one is Slot & NewKindRow[] => one.length > 0)
}
export function kindOfLetter<Offered extends { letter: string }>(
  kinds: readonly Offered[],
  event: Keystroke & { repeat?: boolean },
): Offered | null {
  if (chorded(event) || event.repeat || imeTook(event)) return null
  return kinds.find((one) => one.letter === event.key.toLowerCase()) ?? null
}
