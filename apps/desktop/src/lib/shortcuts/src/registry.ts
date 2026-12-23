import { type BindingSpec, canRun, editorBindings, type EditorView, runSpec } from '@orden/editor'
import { canPrint, type ExportId, EXPORT_KEYS, labelOf, printable } from '../../export-formats/src/api'
import {
  paneMoves,
  refreshing,
  revealPanel,
  stepRegionFocus,
  toggleTabOverview,
  workspace,
} from '../../workspace/src/api'
import { modes } from '../../modes/src/api'
import {
  commandRows,
  commandRowsLoaded,
  searching,
  runCommand,
  settingsWindow,
  showQuickAdd,
  untilLoaded,
  pressLoaded,
} from '@orden/contracts'
import { chatsOn, explorerOn, hiddenKinds, passOn, timeOn, todosOn } from '../../gates/src/api'
import { stepSpace, toggleSpacePicker } from '../../spaces/src/api'
import { closeWindow, invoke, isDesktop, reload } from '../../platform/src/api'
import { protection } from '../../protect/src/api'
import { fullscreen, type Platform, viewport } from '../../ui-kit/src/api'
import { type Toward, type Around, closeAfterLabel } from '../../panes/src/api'
import type { UsageVia } from '@orden/sync-core'

const askedAgain = new Set<() => boolean>()
export function hearAgain(answer: () => boolean): () => void {
  askedAgain.add(answer)
  return () => void askedAgain.delete(answer)
}
const NAMES = {
  file: 'File',
  edit: 'Edit',
  format: 'Format',
  paragraph: 'Paragraph',
  view: 'View',
  panel: 'Files and todos',
  canvas: 'Canvas',
  pages: 'Pages',
  table: 'Tables',
  picture: 'Pictures',
  explorer: 'File explorer',
  pass: 'Pass',
  fixed: 'Fixed keys',
}
type Category = keyof typeof NAMES
const isCategory = (name: string): name is Category => name in NAMES
export const CATEGORIES = Object.keys(NAMES)
  .filter(isCategory)
  .map((id) => ({ id, label: () => NAMES[id] }))
export interface AppContext {
  view?: EditorView | undefined
  palette(mode?: 'commands', again?: boolean): void
  fullscreen(): void
  tapped?: boolean
  held?: boolean
}
type Run = (context: AppContext) => void
export interface Shortcut {
  id: string
  label: () => string
  category: Category
  scope: 'app' | 'editor' | 'panel' | 'fixed'
  key: string | null
  mac?: string | null
  win?: string | null
  linux?: string | null
  contextual?: boolean
  alias?: boolean
  shares?: string
  shows?: string
  why?: () => string
  run?: Run
  off?: (view?: EditorView) => boolean
  ticked?: (view?: EditorView) => boolean
  desktop?: boolean
  shown?: () => boolean
}
type Extra = Partial<Omit<Shortcut, 'id' | 'label' | 'category' | 'scope' | 'key'>>
type Label = string | (() => string)
const said = (label: Label) => (typeof label === 'string' ? () => label : label)
const alias = (id: string) => (id.endsWith('.alt') ? { alias: true } : {})
function app(
  category: Category,
  id: string,
  label: Label,
  key: string | null,
  run: Run | string,
  extra: Extra = {},
): Shortcut {
  const runs = typeof run === 'string' ? () => void runCommand(run) : run
  return { id, label: said(label), category, scope: 'app', key, run: runs, ...alias(id), ...extra }
}
type Row = readonly [id: string, label: string, key: string | null, mac?: string | null]
const panel = (category: Category, rows: readonly Row[], extra: Extra = {}): Shortcut[] =>
  rows.map(([id, label, key, mac]) => ({
    ...{ id, label: said(label), category, scope: 'panel', key, contextual: true },
    ...(mac === undefined ? {} : { mac }),
    ...alias(id),
    ...extra,
  }))
function fixed(id: string, label: string, key: string | null, why: string, extra: Extra = {}): Shortcut {
  return { id, label: said(label), category: 'fixed', scope: 'fixed', key, why: said(why), ...extra }
}
export function fromEditor(spec: BindingSpec): Shortcut {
  const group = spec.id.split('.')[0] ?? ''
  return {
    ...spec,
    label: said(spec.label),
    category: group === 'image' ? 'picture' : isCategory(group) ? group : 'edit',
    scope: 'editor',
    run: ({ view }) => view && runSpec(view, spec),
    off: (view) => !view || !canRun(view, spec),
  }
}
async function runExport(id: ExportId) {
  await commandRowsLoaded()
  const command = commandRows('export').find((one) => one.id === `export-${id}`)
  if (command && command.disabled !== true) command.run()
}
const cannotPrint = () => !canPrint || !printable(workspace.active?.kind) || protection.locked(workspace.active?.path)
const oneSpace = () => workspace.shownSpaces.length < 2
const openPalette: Run = (context) => context.palette(undefined, context.tapped)
const openCommands: Run = (context) => context.palette('commands')
const PANE_WAYS: readonly [Toward, string, string][] = [
  ['left', 'h', 'Pane to the left'],
  ['down', 'j', 'Pane below'],
  ['up', 'k', 'Pane above'],
  ['right', 'l', 'Pane to the right'],
]
const APP_ENTRIES: Shortcut[] = [
  app('file', 'app.new', 'New note', 'Mod-Alt-n', () => {
    if (hiddenKinds.offers('note')) workspace.openBlank()
  }),
  app('file', 'app.new-kind', 'New tab', 'Mod-t', () => workspace.newTab()),
  app('file', 'app.new-window', 'New window', null, () => void invoke('new_window').catch(() => undefined), {
    desktop: true,
  }),
  app(
    'file',
    'app.new-private',
    'New private tab',
    'Mod-Shift-n',
    () => {
      if (hiddenKinds.offers('private')) void runCommand('app.new-private')
    },
    { desktop: true, off: () => viewport.touch },
  ),
  app('file', 'app.random-note', 'Random note', null, 'app.random-note'),
  app('file', 'app.close', 'Close note', 'Mod-w', 'app.close'),
  app('file', 'app.close-window', 'Close window', 'Mod-Shift-w', () => void closeWindow(), { desktop: true }),
  app('view', 'app.back', 'Back', 'Alt-ArrowLeft', () => workspace.goBack(), {
    mac: 'Ctrl-[',
    off: () => !workspace.active?.canGoBack,
  }),
  ...panel('view', [
    ['web.address', 'Address', 'Mod-l'],
    ['web.devtools', 'Developer tools', 'F12'],
    ['web.devtools.alt', 'Developer tools', 'Mod-Shift-i', 'Mod-Alt-i'],
    ['web.history', 'History', 'Mod-h', 'Mod-y'],
    ['web.clear-data', 'Delete browsing data', 'Mod-Shift-Delete', 'Mod-Shift-Backspace'],
    ['web.mute', 'Mute site', null],
  ]),
  app('view', 'app.forward', 'Forward', 'Alt-ArrowRight', () => workspace.goForward(), {
    mac: 'Ctrl-]',
    off: () => !workspace.active?.canGoForward,
  }),
  app('file', 'app.reopen', 'Reopen closed tab', 'Mod-Shift-t', () => void workspace.reopenClosed(), {
    off: () => !workspace.closed.any,
  }),
  app('file', 'app.close-right', closeAfterLabel, null, () => closeAroundActive('right'), {
    off: () => !workspace.closesAround(workspace.activeTabId ?? '', 'right'),
  }),
  app('file', 'app.close-all', 'Close all tabs', null, () => closeAroundActive('all'), {
    off: () => !workspace.closesAround(workspace.activeTabId ?? '', 'all'),
  }),
  app('file', 'app.duplicate-tab', 'Duplicate tab', 'Alt-Shift-d', 'app.duplicate-tab', {
    mac: null,
    off: () => !workspace.active || !workspace.canDuplicateTab(workspace.active),
  }),
  app('file', 'app.settings', 'Settings', 'Mod-,', () => settingsWindow().show()),
  app('file', 'app.keys', 'Keyboard shortcuts', 'Mod-Shift-/', () => settingsWindow().show('shortcuts'), { mac: null }),
  app('file', 'app.print', 'Print', 'Mod-p', () => void (cannotPrint() || runCommand('export.print')), {
    off: cannotPrint,
  }),
  ...EXPORT_KEYS.map((id) => {
    const label = () => labelOf(id)
    return app('file', `export.${id}`, label, null, () => void runExport(id))
  }),
  app('view', 'app.next-note', 'Next note', 'Mod-Tab', (context) => cycleTab(1, true, context.held), {
    mac: 'Ctrl-Tab',
  }),
  app('view', 'app.previous-note', 'Previous note', 'Mod-Shift-Tab', (context) => cycleTab(-1, true, context.held), {
    mac: 'Ctrl-Shift-Tab',
  }),
  app('view', 'app.next-note.alt', 'Next note', 'Mod-PageDown', () => cycleTab(1), { mac: 'Mod-Shift-]' }),
  app('view', 'app.previous-note.alt', 'Previous note', 'Mod-PageUp', () => cycleTab(-1), { mac: 'Mod-Shift-[' }),
  app('view', 'app.move-tab-left', 'Move tab left', 'Mod-Shift-PageUp', () => moveTab(-1)),
  app('view', 'app.move-tab-right', 'Move tab right', 'Mod-Shift-PageDown', () => moveTab(1)),
  app('view', 'app.deselect-tab', 'Deselect tab', 'Mod-d', () => workspace.deselect(), {
    off: () => !workspace.active,
  }),
  app('view', 'app.deselect-all', 'Deselect all tabs', 'Mod-Shift-d', () => workspace.deselectAll(), {
    off: () => !workspace.tabs.some((one) => workspace.panes.at(one.paneId)),
  }),
  ...panel('view', [['tabs.rename', 'Rename', 'F2']]),
  app('view', 'pane.split-right', 'Split right', 'Mod-Alt-ArrowRight', () => workspace.split('row'), {
    mac: 'Mod-Ctrl-ArrowRight',
    off: () => !workspace.canSplit('row'),
  }),
  app('view', 'pane.split-down', 'Split down', 'Mod-Alt-ArrowDown', () => workspace.split('column'), {
    mac: 'Mod-Ctrl-ArrowDown',
    off: () => !workspace.canSplit('column'),
  }),
  app('view', 'pane.move-tab', 'Move to other pane', 'Mod-Alt-Shift-ArrowRight', 'pane.move-tab', {
    off: () => !workspace.canMoveToOtherPane(workspace.activeTabId ?? ''),
  }),
  app('view', 'pane.focus-next', 'Other pane', 'Mod-Alt-o', () => workspace.panes.focusNext(), {
    off: () => workspace.panes.count < 2,
  }),
  ...PANE_WAYS.map(([toward, letter, label]) => {
    const move = () => void pressLoaded(paneMoves).then((one) => one.movePane(toward))
    return app('view', `pane.focus-${toward}`, label, `Alt-${letter}`, move, { mac: null })
  }),
  app('view', 'app.tab-overview', 'Tabs', 'Alt Alt', () => toggleTabOverview()),
  app('view', 'app.palette', 'Command palette', 'Mod-k', openPalette, { shares: 'format.link' }),
  app('view', 'app.palette.alt', 'Command palette', null, openPalette, { shares: 'format.link' }),
  app('view', 'app.palette.open', 'Command palette', 'Mod-o', openPalette, { alias: true }),
  app('view', 'app.commands', 'Commands', 'Mod-Shift-p', openCommands),
  app('view', 'app.commands.alt', 'Commands', null, openCommands),
  app('file', 'app.quick-add', 'Add task', 'Ctrl-Alt-Space', () => showQuickAdd(), {
    mac: 'Mod-Ctrl-a',
    shown: () => todosOn(),
  }),
  ...panel('file', [['tasks.quick-add', 'Add task', 'q']], { alias: true, shown: () => todosOn() }),
  app('view', 'app.sidebar', 'Left sidebar', 'Mod-Shift-l', () => workspace.toggleSidebar(), {
    mac: 'Mod-Ctrl-s',
    shows: 'app.sidebar.alt',
    ticked: () => !!workspace.panel,
  }),
  app('view', 'app.sidebar.alt', 'Left sidebar', 'Mod-b', () => workspace.toggleSidebar(), { shares: 'format.bold' }),
  app('view', 'app.right-sidebar', 'Right sidebar', 'Mod-.', () => workspace.toggleSidebar('right'), {
    off: () => !workspace.right.length,
    ticked: () => !!workspace.openOn('right'),
  }),
  app('view', 'app.right-sidebar.alt', 'Right sidebar', 'Mod-Alt-b', () => workspace.toggleSidebar('right'), {
    mac: 'Mod-Ctrl-i',
  }),
  app('view', 'app.files', 'Files', 'Mod-Shift-e', () => revealPanel('tree'), { mac: 'Mod-Alt-ArrowLeft' }),
  app('panel', 'app.reveal', 'Show in the file list', null, () => workspace.revealNote(), {
    off: () => !workspace.active?.path,
  }),
  app('panel', 'app.fold-list', 'Collapse the file list', null, () => workspace.foldList(), {
    off: () => !workspace.unfolded,
  }),
  app('view', 'app.outline', 'Outline', 'Mod-Shift-o', () => revealPanel('outline')),
  app('view', 'app.search', 'Search this space', 'Mod-Shift-f', (context) => searching()?.fromView(context.view)),
  app('view', 'app.refresh', 'Reload', null, () => {
    void refreshing()
      .then(({ refreshHere }) => refreshHere())
      .catch(() => undefined)
  }),
  app('view', 'app.links', 'Links', 'Mod-Shift-b', () => revealPanel('links')),
  app('paragraph', 'app.handwriting', 'Handwriting', null, 'app.handwriting'),
  app('view', 'app.tasks', 'Todos', 'Mod-Shift-y', 'views.todos', { shown: () => todosOn() }),
  app('view', 'app.chats', 'Chats', 'Mod-Shift-u', () => revealPanel('chats'), {
    mac: 'Mod-Alt-ArrowRight',
    shown: () => chatsOn(),
  }),
  app('view', 'app.time', 'Time tracker', null, () => revealPanel('time'), { shown: () => timeOn() }),
  app('view', 'time.tab', 'Open time tracker', null, 'time.tab', { shown: () => timeOn() }),
  app('view', 'time.start', 'Start timer', null, 'time.start', { shown: () => timeOn() }),
  app('view', 'time.stop', 'Stop timer', null, 'time.stop', { shown: () => timeOn() }),
  ...panel('view', [
    ['terminal.reconnect', 'Reconnect', 'Mod-Enter'],
    ['chat.jump-new', 'New messages', 'Mod-j'],
    ['chat.record', 'Voice message', 'Mod-Shift-m'],
    ['chat.search', 'Search this chat', 'Mod-f'],
    ['chat.members', 'Members', 'Mod-u'],
  ]),
  ...(__AI__
    ? [
        app('view', 'app.ask', 'Ask', 'Mod-Shift-a', () => {
          if (![...askedAgain].some((answer) => answer())) revealPanel('ask')
        }),
        app('view', 'app.ask-selection', 'Selection to the AI panel', 'Mod-Alt-k', 'app.ask-selection'),
        app('view', 'app.quick-question', 'Quick question', 'Mod Mod', 'app.quick-question'),
        app('view', 'agents.stop', 'Stop agents', 'Mod-Alt-Shift-k', 'agents.stop', {
          mac: 'Mod-Ctrl-Alt-k',
          desktop: true,
        }),
      ]
    : []),
  app('view', 'app.reload', 'Reload Orden', 'Mod-r', () => void reload()),
  app('view', 'app.scratchpad', 'Scratchpad', 'Mod-n', 'app.scratchpad'),
  app('view', 'app.scratchpad.alt', 'Scratchpad', 'Mod-Shift-x', 'app.scratchpad'),
  app('view', 'app.region-next', 'Next section', 'F6', () => void stepRegionFocus(1)),
  app('view', 'app.region-previous', 'Previous section', 'Shift-F6', () => void stepRegionFocus(-1)),
  app('view', 'space.previous', 'Previous space', 'Mod-Shift-,', () => stepSpace(-1), { off: oneSpace }),
  app('view', 'space.next', 'Next space', 'Mod-Shift-.', () => stepSpace(1), { off: oneSpace }),
  app('view', 'space.switcher', 'Spaces', 'Mod-Space', toggleSpacePicker, { mac: 'Mod-Shift-s' }),
  app('view', 'space.switcher.alt', 'Spaces', 'Mod-Shift-Space', toggleSpacePicker, { mac: null }),
  app(
    'view',
    'app.explorer',
    'File explorer',
    'Mod-Alt-e',
    () => {
      if (hiddenKinds.offers('explorer')) void runCommand('app.explorer')
    },
    { desktop: true },
  ),
  app('view', 'tab.flip', 'Switch between terminal and file explorer', 'Mod-Alt-u', () => flipTab(), {
    desktop: true,
    shown: () => explorerOn(),
  }),
  app('view', 'app.pass', 'Pass', 'Mod-Alt-v', 'pass.open', { shown: () => passOn() }),
  app('view', 'app.graph', 'Graph', null, () => workspace.openGraph()),
  app('view', 'app.source', 'Source mode', 'Mod-/', (context) => modes.toggleSource(context.view), {
    ticked: (view) => modes.sourceIn(view),
  }),
  app('view', 'app.reading', 'Reading', 'Mod-e', () => workspace.toggleReading(), {
    off: () => workspace.active?.kind !== 'note',
    ticked: () => !!workspace.active?.reading,
  }),
  app('view', 'app.fullscreen', 'Fullscreen', 'F11', (context) => context.fullscreen(), {
    mac: 'Mod-Ctrl-f',
    ticked: () => fullscreen.on,
  }),
  app(
    'view',
    'app.fill-tab',
    'Full window',
    'Shift-F11',
    () => void pressLoaded(() => import('../../tab-fill/src/api')).then((one) => one.toggleFill()),
    {
      mac: 'Mod-Ctrl-Shift-f',
      off: () => workspace.panes.fills === null && !workspace.activeTabId,
      ticked: () => workspace.panes.fills !== null,
    },
  ),
  app('view', 'app.zoom-in', 'Zoom in', 'Mod-=', () => workspace.zoomPage('in') || modes.step('zoom', 1)),
  app('view', 'app.zoom-out', 'Zoom out', 'Mod--', () => workspace.zoomPage('out') || modes.step('zoom', -1)),
  app('view', 'app.zoom-reset', 'Actual size', 'Mod-0', () => workspace.zoomPage('reset') || modes.set('zoom', 1)),
]
const DIGITS = [1, 2, 3, 4, 5, 6, 7, 8, 9]
const NUMBERED: Shortcut[] = [
  ...DIGITS.map((digit) => {
    const [label, tab] = digit === 9 ? (['Last note', 'last'] as const) : ([`Note ${digit}`, digit - 1] as const)
    return app('view', `app.note-${digit}`, label, `Mod-Alt-${digit}`, () => showTab(tab), { mac: `Mod-${digit}` })
  }),
  ...DIGITS.map((digit) => {
    const id = digit === 9 ? 'app.note-ninth' : `app.note-${digit}.alt`
    return app('view', id, `Note ${digit}`, `Alt-${digit}`, () => showTab(digit - 1), { mac: null })
  }),
  app('view', 'app.note-9.alt', 'Last note', 'Alt-0', () => showTab('last'), { mac: null }),
]
export function showTab(at: number | 'last') {
  const tabs = workspace.tabsIn(workspace.panes.focusedId)
  const tab = at === 'last' ? tabs.at(-1) : tabs[at]
  if (tab) workspace.activate(tab.id)
}
const LIST_KEYS = [
  'tree.delete',
  'tree.deselect',
  'tree.down',
  'tree.extend-down',
  'tree.extend-up',
  'tree.select-all',
  'tree.toggle',
  'tree.up',
]
export const BORROWED_KEYS: Readonly<Record<string, ReadonlySet<string>>> = {
  explorer: new Set([...LIST_KEYS, 'tree.open', 'tree.rename']),
  todos: new Set([...LIST_KEYS, 'tree.delete.alt', 'tree.move-down', 'tree.move-up']),
}
const PANEL_ENTRIES: Shortcut[] = [
  ...panel('panel', [
    ['tree.select-all', 'Select every file or todo', 'Mod-a'],
    ['tree.deselect', 'Clear the selection', 'Escape'],
    ['tree.delete', 'Delete the selected files or todos', 'Delete', 'Mod-Backspace'],
    ['tree.delete.alt', 'Delete the selected files or todos', 'Backspace', 'Mod-Delete'],
    ['tree.down', 'Next file or todo', 'ArrowDown'],
    ['tree.up', 'Previous file or todo', 'ArrowUp'],
    ['tree.into', 'Show what it holds', 'ArrowRight'],
    ['tree.out', 'Hide what it holds', 'ArrowLeft'],
    ['tree.open', 'Open', 'Enter'],
    ['tree.rename', 'Rename', 'F2', 'Mod-Enter'],
    ['tree.extend-down', 'Select down', 'Shift-ArrowDown'],
    ['tree.extend-up', 'Select up', 'Shift-ArrowUp'],
    ['tree.toggle', 'Select or deselect', 'Mod-Shift-Enter'],
    ['tree.duplicate', 'Duplicate', null],
    ['tree.move-up', 'Move up', 'Alt-ArrowUp'],
    ['tree.move-down', 'Move down', 'Alt-ArrowDown'],
    ['list.menu', 'Menu for this row', 'Shift-F10'],
    ['list.menu.alt', 'Menu for this row', 'ContextMenu'],
  ]),
  ...panel('explorer', [
    ['explorer.parent', 'Folder above', 'Backspace', 'Mod-ArrowUp'],
    ['explorer.parent.alt', 'Folder above', 'Alt-ArrowUp'],
    ['explorer.location', 'Type a location', 'Mod-l', 'Mod-Shift-g'],
    ['explorer.hidden', 'Hidden files', 'Mod-h', 'Mod-Shift-h'],
    ['explorer.new-folder', 'New folder', 'Mod-Shift-n'],
    ['explorer.delete', 'Delete for good', 'Shift-Delete', 'Mod-Alt-Backspace'],
    ['explorer.filter', 'Filter', 'Mod-f'],
    ['explorer.search', 'Search below this folder', 'Mod-Shift-f'],
    ['explorer.look', 'Quick look', 'Space'],
    ['explorer.preview', 'Preview', 'Alt-p', 'Mod-Alt-p'],
    ['explorer.list', 'List', 'Mod-1'],
    ['explorer.grid', 'Grid', 'Mod-2'],
    ['explorer.columns', 'Columns', 'Mod-3'],
  ]),
  ...panel(
    'pass',
    [
      ['pass.search', 'Search Pass', 'Mod-f'],
      ['pass.new-login', 'New login', 'Mod-n'],
    ],
    { shown: () => passOn() },
  ),
  ...panel('canvas', [
    ['canvas.tool.select', 'Select', 'v'],
    ['canvas.tool.hand', 'Pan', 'h'],
    ['canvas.tool.draw', 'Draw', 'd'],
    ['canvas.tool.erase', 'Erase', 'e'],
    ['canvas.tool.lasso', 'Lasso', 'q'],
    ['canvas.tool.text', 'Card', 'c'],
    ['canvas.tool.words', 'Text', 'w'],
    ['canvas.tool.file', 'Note', 'n'],
    ['canvas.tool.picture', 'Picture', 'i'],
    ['canvas.tool.link', 'Link', 'k'],
    ['canvas.tool.group', 'Frame', 'f'],
    ['canvas.tool.rect', 'Rectangle', 'r'],
    ['canvas.tool.ellipse', 'Oval', 'o'],
    ['canvas.tool.rhombus', 'Diamond', 'm'],
    ['canvas.tool.triangle', 'Triangle', 't'],
    ['canvas.tool.line', 'Line', 'l'],
    ['canvas.tool.arrow', 'Arrow', 'a'],
    ['canvas.tool.elbow', 'Elbow', 'b'],
    ['canvas.write', 'Write in what is picked', 'Enter'],
    ['canvas.group', 'Group', 'g'],
    ['canvas.ungroup', 'Ungroup', 'u'],
    ['canvas.delete', 'Delete what is picked', 'Delete'],
    ['canvas.duplicate', 'Duplicate', 'Mod-d'],
    ['canvas.fit', 'Fit the canvas', 'Mod-Alt-0', 'Shift-1'],
    ['canvas.zoom.in', 'Zoom in', 'Mod-Alt-=', 'Mod-='],
    ['canvas.zoom.out', 'Zoom out', 'Mod-Alt--', 'Mod--'],
    ['canvas.zoom.actual', 'Actual size', null, 'Mod-0'],
    ['canvas.upright', 'Turn upright', 'Mod-Alt-r'],
    ['canvas.frame', 'Zoom to what is picked', 'Mod-1', 'Shift-2'],
    ['canvas.find', 'Find on the canvas', 'Mod-f'],
    ['canvas.front', 'Bring to front', 'Mod-Shift-]', 'Mod-Alt-]'],
    ['canvas.forward', 'Bring forward', 'Mod-]'],
    ['canvas.back', 'Send to back', 'Mod-Shift-[', 'Mod-Alt-['],
    ['canvas.backward', 'Send backward', 'Mod-['],
    ['canvas.nudge.left', 'Nudge left', 'ArrowLeft'],
    ['canvas.nudge.right', 'Nudge right', 'ArrowRight'],
    ['canvas.nudge.up', 'Nudge up', 'ArrowUp'],
    ['canvas.nudge.down', 'Nudge down', 'ArrowDown'],
    ['canvas.delete.alt', 'Delete what is picked', 'Backspace'],
  ]),
  ...panel('pages', [
    ['pages.zoom.in', 'Zoom in', 'Mod-Alt-=', 'Mod-='],
    ['pages.zoom.out', 'Zoom out', 'Mod-Alt--', 'Mod--'],
    ['pages.fit', 'Fit width', 'Mod-Alt-0', 'Shift-1'],
    ['pages.fit.page', 'Fit page', null, 'Shift-2'],
    ['pages.add', 'Add a page', null],
  ]),
  ...panel('view', [
    ['web.address.alt', 'Address', 'Alt-d', null],
    ['web.reload', 'Reload', 'F5', 'Mod-r'],
    ['web.reload.alt', 'Reload', 'Mod-r', null],
    ['web.fresh', 'Hard reload', 'Mod-Shift-r'],
    ['web.fresh.alt', 'Hard reload', 'Mod-F5', null],
    ['web.stop', 'Stop', 'Escape'],
    ['web.back', 'Back', null, 'Mod-['],
    ['web.forward', 'Forward', null, 'Mod-]'],
  ]),
  ...(__AI__
    ? panel('view', [
        ['ai.mode', 'Next mode', 'Shift-Tab'],
        ['ai.model', 'Model and effort', 'Alt-p'],
        ['ai.effort', 'Next effort', 'Alt-t'],
        ['ai.steer', 'Send into the running answer', 'Mod-Enter'],
        ['ai.stop', 'Stop the answer', 'Escape'],
        ['ai.unfold', 'Open every step', 'Mod-o'],
        ['ai.new', 'New chat', 'Mod-n'],
        ['ai.approve', 'Approve what the AI asks', 'Mod-Shift-Enter'],
        ['ai.deny', 'Deny what the AI asks', 'Mod-Shift-Backspace'],
      ])
    : []),
  ...panel('edit', [['field.dictate', 'Dictate', 'Alt-v']]),
  ...panel('view', [['palette.scope', 'Search all spaces or only this one', 'Alt-a']]),
]
let cycling: typeof import('../../tab-cycle/src/api') | null = null
function cycleTab(direction: number, mayUseOrder = false, held = false) {
  if (cycling) {
    cycling.cycleTab(direction, mayUseOrder, held)
    return
  }
  void pressLoaded(() => import('../../tab-cycle/src/api')).then((one) => {
    cycling = one
    one.cycleTab(direction, mayUseOrder, held)
  })
}
function flipTab() {
  const kind = workspace.active?.kind
  if (kind === 'terminal' || kind === 'explorer') void runCommand(`${kind}.turn`)
}
function closeAroundActive(which: Around) {
  const id = workspace.activeTabId
  if (which === 'all') void workspace.closeAllIn(workspace.panes.focusedId)
  else if (id) void workspace.closeAround(id, which)
}
function moveTab(direction: number) {
  const paneId = workspace.panes.focusedId
  const tabs = workspace.tabsIn(paneId)
  const at = tabs.findIndex((tab) => tab.id === workspace.activeTabId)
  const tab = tabs[at]
  const slot = at + direction
  if (!tab || slot < 0 || slot >= tabs.length) return
  workspace.moveTab(tab.id, paneId, slot)
}
const CLIPBOARD = 'The clipboard belongs to the system.'
export const FIXED_ENTRIES: Shortcut[] = [
  fixed('fixed.cut', 'Cut', 'Mod-x', CLIPBOARD),
  fixed('fixed.copy', 'Copy', 'Mod-c', CLIPBOARD),
  fixed('fixed.paste', 'Paste', 'Mod-v', CLIPBOARD),
  fixed(
    'fixed.caret',
    'Moving the caret',
    null,
    'The arrow keys, Home, End, Page up and Page down belong to the text.',
  ),
  fixed('fixed.delete', 'Deleting a character', null, 'Backspace and Delete belong to the text.'),
  fixed('fixed.newline', 'New line', 'Enter', 'Enter closes a code block and carries a list on.'),
  fixed('fixed.tab', 'Indent with Tab', 'Tab', 'Tab moves on through the app as well as indenting.'),
  fixed('fixed.escape', 'Escape', 'Escape', 'Escape closes whatever is open.'),
  fixed(
    'fixed.lists',
    'Moving through a list',
    null,
    'The arrow keys, Enter and Esc work whatever is open; they are not shortcuts.',
  ),
  fixed('fixed.quit', 'Quit', 'Alt-F4', 'Your system takes this key before the app sees it.', { mac: 'Mod-q' }),
]
export const SHORTCUTS: Shortcut[] = [
  ...APP_ENTRIES,
  ...NUMBERED,
  ...editorBindings.map(fromEditor),
  ...PANEL_ENTRIES,
  ...FIXED_ENTRIES,
]
export const BY_ID = new Map(SHORTCUTS.map((one) => [one.id, one]))
export const nameFor = (id: string): string => BY_ID.get(id)?.label() ?? id
export const offeredHere = (entry: Shortcut): boolean => (isDesktop || !entry.desktop) && entry.shown?.() !== false
export const runnable = (id: string): boolean => SHORTCUTS.some((one) => one.id === id && one.run && offeredHere(one))
export function runEntry(id: string, context: AppContext, via?: UsageVia): boolean {
  const entry = BY_ID.get(id)
  if (!entry?.run || !offeredHere(entry) || (entry.scope === 'editor' && !context.view)) return false
  if (via) void untilLoaded(() => import('../../usage/src/api')).then((one) => one.ran(id, via))
  entry.run(context)
  return true
}
export const SYSTEM_KEYS: Record<Platform, string[]> = {
  mac: [
    'Mod-q',
    'Mod-h',
    'Mod-Alt-h',
    'Mod-m',
    'Mod-Shift-q',
    'Mod-Alt-Escape',
    'Mod-Ctrl-q',
    'Mod-Tab',
    'Mod-Shift-Tab',
    'Mod-`',
    'Mod-Shift-`',
    'Mod-Space',
    'Mod-Shift-Space',
    'Mod-Alt-Space',
    'Ctrl-Space',
    'Ctrl-Shift-Space',
    'Ctrl-Alt-Space',
    'Mod-Ctrl-Space',
    'Mod-Shift-3',
    'Mod-Shift-4',
    'Mod-Shift-5',
    'Ctrl-ArrowUp',
    'Ctrl-ArrowDown',
    'Ctrl-ArrowLeft',
    'Ctrl-ArrowRight',
    'F11',
    'Mod-Alt-d',
    'Mod-Ctrl-d',
  ],
  win: ['Alt-F4', 'Alt-Tab', 'Meta-l', 'Ctrl-Shift-Escape'],
  linux: ['Alt-F4', 'Alt-Tab'],
}
export const DICTATION_TAPS: Record<Platform, string[]> = { mac: ['Ctrl Ctrl'], win: [], linux: [] }
export const BROWSER_KEYS = [
  'F12',
  'F5',
  'F11',
  'Mod-Shift-i',
  'Mod-Shift-j',
  'Mod-Shift-c',
  'Mod-r',
  'Mod-Shift-r',
  'Mod-w',
  'Mod-t',
  'Mod-n',
  'Mod-Shift-n',
  'Mod-Shift-t',
]
