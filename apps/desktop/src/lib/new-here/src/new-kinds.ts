import { portOf, runCommand, webPages } from '@orden/contracts'
import type { IconNode } from 'lucide'
import type { FileMark } from '@orden/contracts'
import { hiddenKinds, type KindName, kindsHere } from '../../gates/src/api'
import { kindLabel } from './kind-words'
import { menu, type MenuEntry } from '../../ui-kit/src/api'
import { workspace } from '../../workspace/src/api'

type KindLine = 'notes' | 'terminals' | 'browser' | 'apps'
const LINES: readonly KindLine[] = ['notes', 'terminals', 'browser', 'apps']
const LINE_TITLES: Record<KindLine, string> = {
  notes: 'Notes',
  terminals: 'Terminals',
  browser: 'Browser',
  apps: 'Apps',
}
export const lineTitle = (line: KindLine): string => LINE_TITLES[line]
export interface NewKindRow {
  kind: KindName
  line: KindLine
  label: () => string
  mark: FileMark
  icon?: IconNode
  letter: string
  make: (paneId?: string) => void
  others?: (paneId?: string) => Promise<MenuEntry[]>
  paintedApart?: boolean
  ready?: () => void
}
const making = () => {
  const found = portOf('terminal.making')
  return found.ok ? found.value : null
}
function inPane(paneId: string | undefined, make: () => unknown) {
  if (paneId !== undefined) workspace.focusPane(paneId)
  void make()
}
const opening =
  (open: () => unknown): NewKindRow['make'] =>
  (paneId) =>
    inPane(paneId, open)
const ONLINE: IconNode = [
  ['path', { d: 'M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z' }],
  ['path', { d: 'm7.5 11.5 2 1.75-2 1.75' }],
  ['path', { d: 'M12 15h3' }],
]
const ROWS: Record<KindName, Omit<NewKindRow, 'kind' | 'label'>> = {
  note: { line: 'notes', mark: 'note', letter: 'n', make: opening(() => workspace.openBlank()) },
  canvas: { line: 'notes', mark: 'canvas', letter: 'c', make: opening(() => workspace.newCanvas()) },
  pages: { line: 'notes', mark: 'pages', letter: 'p', make: opening(() => workspace.newPages()) },
  explorer: { line: 'apps', mark: 'folder', letter: 'f', make: opening(() => runCommand('app.explorer')) },
  pass: { line: 'apps', mark: 'key', letter: 'k', make: opening(() => runCommand('pass.open')) },
  terminal: {
    line: 'terminals',
    mark: 'terminal',
    letter: 'r',
    make: opening(() => making()?.open()),
    others: async (paneId) => (await making()?.shells((shell) => inPane(paneId, () => making()?.open(shell)))) ?? [],
    ready: () => void making()?.warm(),
  },
  remote: { line: 'terminals', mark: 'remote', letter: 's', make: (paneId) => void making()?.pickHost(paneId) },
  online: {
    line: 'terminals',
    mark: 'terminal',
    icon: ONLINE,
    letter: 'o',
    make: opening(() => making()?.online()),
  },
  web: {
    line: 'browser',
    mark: 'web',
    paintedApart: true,
    letter: 'w',
    make: opening(async () => {
      const home = await webPages().searchHome()
      if (home) workspace.openPage(home)
    }),
  },
  private: {
    line: 'browser',
    mark: 'web',
    paintedApart: true,
    letter: 'i',
    make: opening(() => workspace.openWebsite(true)),
  },
}
export function newKinds(): NewKindRow[] {
  return kindsHere().map((kind) => ({ kind, label: () => kindLabel(kind), ...ROWS[kind] }))
}
export function offeredKinds(): NewKindRow[] {
  const shown = hiddenKinds.shown
  return newKinds().filter((one) => shown.includes(one.kind))
}
export function kindLines(kinds: readonly NewKindRow[]): NewKindRow[][] {
  return LINES.map((line) => kinds.filter((one) => one.line === line)).filter((line) => line.length > 0)
}
export function showOthers(one: NewKindRow, card: Element, paneId?: string, before?: () => void): boolean {
  const others = one.others
  if (!others) return false
  const box = card.getBoundingClientRect()
  void others(paneId).then((rows) => {
    const at = new MouseEvent('contextmenu', { clientX: box.left, clientY: box.bottom })
    const choosing = rows.map((row) =>
      row === null
        ? row
        : {
            ...row,
            run: () => {
              before?.()
              row.run()
            },
          },
    )
    menu.show(at, choosing, { title: one.label(), opener: card })
  })
  return true
}
