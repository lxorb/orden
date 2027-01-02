import { protection } from '../../protect/src/api'
import { copyNoteLink, hasLink } from './link'
import { type EditorView, insertAiBlock, keylessCommands, type SlashBlock } from '@orden/editor'
import { reformatDocument } from '@orden/editor/reformat'
import { account } from '../../accounts/src/api'
import { busy, prompt, viewport, type MenuAction, fullscreen } from '../../ui-kit/src/api'
import { turnedOff, basesOn, hiddenKinds, type KindName, passOn, timeOn, todosOn } from '../../gates/src/api'
import { composerCommands } from './composer-commands'
import { links } from '../../link-index/src/api'
import { canPrint } from '../../export-formats/src/api'
import { canInsertPicture, canTakePhoto, insertPicture, takePhoto } from './insert-picture'
import { SLASH_LOOKS } from './slash-look'
import { moveTargets } from '../../tree/src/api'
import { revealPanel, workspace, agentMarks } from '../../workspace/src/api'
import { newSpace, shareSpace } from '../../spaces/src/api'
import { canShare, canShareItem, canWriteAt, shareThisFile } from '../../sharing/src/api'
import { lockAllEntry, protectEntries } from '../../protect-ui/src/api'
import { awayEntries, stackRow } from '../../row-menu/src/api'
import { updates, ISSUES_URL, SOURCE_URL } from '../../updates/src/api'
import { choosesFrame, modes } from '../../modes/src/api'
import { type AppContext, BY_ID, fromEditor, shortcuts } from '../../shortcuts/src/api'
import { internal, invoke, isDesktop, isNative, openExternal, isMarkdownPath, samePath } from '../../platform/src/api'
import { exportUnprotected } from './space-out'
import { SCHEME_CHOICES, SCHEME_NAMES } from '../../theme-looks/src/api'
import { theme } from '../../theme/src/api'
import { isUnsaved } from '../../documents/src/api'
import { askPlace } from '../../save-place/src/api'
import { tabOps, tabToSpace } from '../../tab-strip/src/api'
import { randomChoices } from './random-note'
import { showFeedback } from '../../surfaces/src/api'
import {
  HERE,
  commandRows,
  commandRowsLoaded,
  onceLoaded,
  runCommand,
  settingsWindow,
  pressLoaded,
} from '@orden/contracts'
import { formerNames } from '../../new-here/src/api'
import type { AgentsMay, DialogAnswer, Reach, Reaches, Touches } from '@orden/contracts'

const filesOut = onceLoaded(() => import('../../files-out/src/api'))
const settingsPart = onceLoaded(() => import('../../settings/src/api'))
const looks = onceLoaded(() => import('../../theme-looks/src/api'))
export interface Command extends MenuAction, Reaches {
  id: string
  run: (answer?: DialogAnswer, reach?: Reach) => unknown
  also?: readonly string[]
  byHand?: boolean
  ownWindow?: boolean
}
type More = Partial<Command>
const says = (touches: Touches, agents: AgentsMay): Reaches => ({ touches, agents })
const READER = says('nothing', 'reader')
const READER_NOTE = says('note', 'reader')
const VIEW = says('nothing', 'view')
const NEW_NOTE = says('nothing', 'new-note')
const SETTINGS = says('nothing', 'settings')
const SHARING = says('nothing', 'sharing')
const WORDS = says('note', 'notes.write')
const CONVERTS = says('note-and-space', 'notes.write')
const PRINTS = says('note', 'view')
const PLACE = says('note', 'tree')
const WEBSITES = says('space', 'tree')
const UNDO = says('everywhere', 'tree')
const EXPORT = says('note-and-space', 'notes.read')
const AI_BLOCK = { id: 'ai-block', label: 'AI block', key: null, run: insertAiBlock, on: 'text' } as const
const KEYLESS = [...keylessCommands, ...(__AI__ ? [AI_BLOCK] : [])]
const ENTRIES = new Map([...KEYLESS.map((spec) => [spec.id, fromEditor(spec)] as const), ...BY_ID])
const when = (offered: boolean, ...rows: Command[]) => (offered ? rows : [])
export const inFront = (view?: EditorView): AppContext => ({
  view,
  palette: () => undefined,
  fullscreen: () => void fullscreen.toggle(workspace.panes),
})
export function rowOf(id: string, context: AppContext, more: More = {}): Command {
  const entry = ENTRIES.get(id)
  if (!entry) throw new Error(`no command ${id}`)
  return {
    id,
    ...(id.startsWith('view.') ? VIEW : WORDS),
    label: entry.label(),
    hint: shortcuts.hint(id),
    command: id,
    disabled: (!!entry.desktop && !isDesktop) || !!entry.off?.(context.view),
    ...(entry.ticked ? { checked: entry.ticked(context.view) } : {}),
    run: () => entry.run?.(context),
    ...more,
  }
}
const act = (reaches: Reaches, id: string, label: string, run: Command['run'], more: More = {}): Command => ({
  ...reaches,
  id,
  label,
  run,
  ...more,
})
const tells = (reaches: Reaches, id: string, label: string, command: string, more?: More) =>
  act(reaches, id, label, () => void runCommand(command), more)
const keyed = (reaches: Reaches, id: string, key: string, more: More = {}, view?: EditorView) =>
  rowOf(key, inFront(view), { ...reaches, id, ...more })
const apps = (reaches: Reaches, ...ids: string[]) => ids.map((id) => keyed(reaches, id, `app.${id}`))
function toggled(reaches: Reaches, id: string, key: string, on: string, view?: EditorView, off?: string): Command {
  const { checked, ...row } = keyed(reaches, id, key, {}, view)
  return { ...row, label: checked ? on : (off ?? row.label) }
}
export const sourceRow = (view?: EditorView) => toggled(SETTINGS, 'source', 'app.source', 'Leave source mode', view)
export const plain = {
  history: () =>
    act(VIEW, 'history', 'Version history', () => (settingsWindow().historyOpen = true), {
      disabled: !workspace.active?.path || protection.locked(workspace.active.path),
    }),
  onTop: () =>
    act(VIEW, 'always-on-top', 'Always on top', () => modes.toggle('alwaysOnTop'), { checked: modes.alwaysOnTop }),
  update: () => act(READER, 'update', 'Check for updates', () => void updates.check(), { disabled: !isDesktop }),
  news: () =>
    act(READER, 'whats-new', "What's new", () => void updates.showNews(), { also: ['changelog', 'release notes'] }),
  report: () => act(READER, 'report-issue', 'Report an issue', () => void openExternal(ISSUES_URL)),
  source: () => act(READER, 'source-code', 'Source code', () => void openExternal(SOURCE_URL)),
}
export function accountCommands(): Command[] {
  if (account.unreached) return []
  if (!account.user) return [act(READER, 'signin', 'Sign in', () => (account.form.open = true))]
  const { email } = account.user
  return [
    act(READER, 'signout', email ? `Sign out ${email}` : 'Sign out', () => void account.leave(), { byHand: true }),
  ]
}
const opened = async (which: 'customCss' | 'snippets') => workspace.open(await invoke('own_place', { which }))
async function revealed(which: 'log' | 'themes') {
  const path = await invoke('own_place', { which })
  const { reveal } = await pressLoaded(filesOut)
  await reveal(path)
}
function importCommands(): Command[] {
  const asked = (id: string) => () => {
    settingsWindow().show('import')
    void runCommand(id)
  }
  return [
    tells(READER, 'import', 'Import files', 'import.show'),
    act(READER, 'import-obsidian', 'Import from Obsidian', asked('import.obsidian')),
    tells(READER, 'import-notion', 'Import from Notion', 'import.notion'),
    ...(isDesktop ? [act(READER, 'import-zen', 'Import from Zen', asked('import.zen'))] : []),
  ]
}
function agentRows(): Command[] {
  if (!__AI__ || !agentMarks.heard) return []
  const show = () => {
    revealPanel('ask')
    void runCommand('ai.threads')
  }
  return [act(READER, 'agents', 'Agents', show), keyed(READER, 'agents-stop', 'agents.stop', { ownWindow: true })]
}
function tabCommands(): Command[] {
  const tab = workspace.active
  const id = tab?.id ?? ''
  const path = tab?.path ?? null
  return [
    ...awayEntries(path).flatMap((entry) => (!entry || entry.danger ? [] : [{ ...entry, id: 'archive', ...PLACE }])),
    ...[...protectEntries(path), ...lockAllEntry()].map((row) => ({
      ...row,
      id: `protect.${row.id}`,
      ...READER,
      ownWindow: true,
    })),
    ...apps(VIEW, 'close-right', 'close-all', 'deselect-tab', 'deselect-all', 'duplicate-tab'),
    act(PLACE, 'rename', 'Rename', () => void pressLoaded(tabOps).then((ops) => ops.renameFromTab(id)), {
      disabled: !tab || !workspace.canRenameFromTab(tab) || (path !== null && !canWriteAt(path)),
    }),
    ...(tab && workspace.shownSpaces.length > 1
      ? [
          act(
            PLACE,
            'move-to-space',
            'Move to space',
            () => void pressLoaded(tabToSpace).then((one) => one.askSpace([id])),
          ),
        ]
      : []),
  ]
}
function paneCommands(): Command[] {
  if (viewport.touch) return []
  const saved = workspace.layouts.all
  return [
    keyed(VIEW, 'split-right', 'pane.split-right'),
    keyed(VIEW, 'split-down', 'pane.split-down'),
    keyed(VIEW, 'move-tab-pane', 'pane.move-tab'),
    keyed(VIEW, 'focus-pane', 'pane.focus-next'),
    { ...stackRow(workspace.panes.focusedId), id: 'stack-tabs', ...VIEW },
    act(VIEW, 'close-pane', 'Close this pane', () => void workspace.closePane(), {
      disabled: workspace.panes.count < 2,
    }),
    act(VIEW, 'save-layout', 'Save layout', () => void askForLayoutName()),
    ...saved.map(({ name }) => act(VIEW, `layout:${name}`, `Layout: ${name}`, () => void workspace.useLayout(name))),
    act(VIEW, 'delete-layout', 'Delete a layout', () => void askWhichLayoutToDelete(), { disabled: !saved.length }),
  ]
}
async function askForLayoutName() {
  const name = await prompt.ask('names', { title: 'Name this layout', placeholder: 'Reading', confirmLabel: 'Save' })
  if (name) workspace.saveLayout(name)
}
async function askWhichLayoutToDelete() {
  const chosen = await prompt.find('names', {
    title: 'Delete a layout',
    options: workspace.layouts.all.map((one) => ({ id: one.name, label: one.name })),
  })
  if (chosen) workspace.layouts.remove(chosen)
}
const LINES = [
  ...['view.fold', 'view.fold-all', 'view.fold-more', 'view.fold-less', 'view.unfold-all'],
  ...['edit.expand-selection', 'edit.shrink-selection', 'edit.select-word', 'edit.insert-line-above'],
  ...['edit.delete-line', 'edit.join-lines', 'edit.sort-lines', 'edit.reverse-lines'],
  ...['edit.upper-case', 'edit.lower-case', 'edit.title-case'],
  ...['edit.duplicate-block', 'edit.move-block-up', 'edit.move-block-down', 'edit.undo', 'edit.redo'],
  ...['format.inline-math', 'format.superscript', 'format.subscript'],
  ...['edit.paste-plain', 'edit.find-next', 'edit.find-previous'],
]
const WRITTEN = [
  ...[1, 2, 3, 4, 5, 6].map((level) => `paragraph.heading-${level}`),
  ...['paragraph.body', 'paragraph.heading-up', 'paragraph.heading-down', 'paragraph.table', 'paragraph.code-block'],
  ...['paragraph.quote', 'paragraph.math-block', 'paragraph.chart', ...(__AI__ ? ['ai-block'] : [])],
  ...['paragraph.callout', 'paragraph.bullet-list', 'paragraph.ordered-list', 'paragraph.task-list'],
]
const LINKED = ['format.link', 'paragraph.footnote', 'paragraph.toc', 'format.comment', 'paragraph.rule', 'page-break']
const written = (ids: string[], view?: EditorView) => ids.map((id) => rowOf(id, inFront(view)))
export const mediaCommands = (view?: EditorView): Command[] => [
  act(WORDS, 'picture', 'Picture', () => void (view && insertPicture(view)), { disabled: !canInsertPicture(view) }),
  act(READER_NOTE, 'photo', 'Photo', () => void (view && takePhoto(view)), {
    byHand: true,
    disabled: !canTakePhoto(view),
  }),
  ...commandRows('record', view),
]
export const blockCommands = (view?: EditorView): Command[] => [
  ...written(WRITTEN, view),
  ...mediaCommands(view),
  ...written(LINKED, view),
]
export function blockRows(): SlashBlock[] {
  const now = (id: string, view: EditorView) =>
    ENTRIES.has(id) ? rowOf(id, inFront(view)) : mediaCommands(view).find((one) => one.id === id)
  const labels = new Map(blockCommands().map((one) => [one.id, one.label]))
  return [...SLASH_LOOKS].flatMap(([id, look]) => {
    const label = labels.get(id)
    if (label === undefined) return []
    const run = (view: EditorView) => void now(id, view)?.run()
    return [{ ...look, label, run, ready: (view: EditorView) => now(id, view)?.disabled !== true }]
  })
}
function moveCommand(): Command[] {
  const note = workspace.active
  const path = note?.path
  if (!path || !canWriteAt(path)) return []
  const targets = moveTargets({
    moving: path,
    tree: workspace.tree,
    spaces: workspace.shownSpaces,
    here: workspace.activeSpace?.root ?? null,
  }).filter((target) => canWriteAt(target.id))
  if (!targets.length) return []
  const moved = async () => {
    const into = await prompt.find('names', { title: 'Move to', options: targets })
    if (!into) return
    const space = workspace.spaces.find((one) => samePath(one.root, into))
    if (space && space.id !== workspace.activeSpaceId)
      await (await pressLoaded(tabToSpace)).toSpace([note.id], space.id)
    else await workspace.moveMany([path], into)
  }
  return [act(PLACE, 'move-note', 'Move this note', () => void moved())]
}
function spaceCommands(): Command[] {
  const space = workspace.activeSpace
  if (!space) return []
  const shown = workspace.shownSpaces
  const path = workspace.active?.path
  const exported: Command['run'] = (answer) =>
    busy.doing(
      'Exporting',
      async () => {
        await workspace.savingSettled()
        const items = workspace.itemMeta.itemsOf(space.root)
        await exportUnprotected(space, (at: string) => items[at] ?? null, answer)
      },
      'export-space',
    )
  return [
    ...moveCommand(),
    ...(shown.length > 1 ? shown : []).map(({ id, name }) =>
      act(VIEW, `space:${id}`, `Space: ${name}`, () => void workspace.showSpace(id), { checked: id === space.id }),
    ),
    ...(canShare(space) ? [act(SHARING, 'share', 'Share this space', () => shareSpace(space))] : []),
    ...(isDesktop && internal.routed?.('read_tree', { root: space.root })
      ? [act(EXPORT, 'export-space', 'Export this space as Markdown and folders', exported)]
      : []),
    ...(path && canShareItem(path)
      ? [act(SHARING, 'share-note', 'Share this note', () => void shareThisFile(path))]
      : []),
  ]
}
function makeCommands(view?: EditorView): Command[] {
  const space = workspace.activeSpace
  const more = { disabled: space ? !canWriteAt(space.root) : false }
  const own = { ownWindow: true }
  const unsaved = workspace.active && isUnsaved(workspace.active.note) ? workspace.active : null
  return [
    ...(unsaved ? [act(WORDS, 'save', 'Save', () => askPlace(unsaved.id), { hint: shortcuts.saveHint })] : []),
    ...apps(VIEW, 'new'),
    ...when(todosOn(), ...apps(READER, 'quick-add')),
    ...commandRows('send', view),
    act(NEW_NOTE, 'new-unique', 'New unique note', () => void workspace.createUniqueNote(HERE), more),
    act(NEW_NOTE, 'new-canvas', 'New canvas', () => void workspace.createCanvas(HERE), more),
    act(NEW_NOTE, 'new-pages', 'New notebook', () => void workspace.createPages(HERE), {
      ...more,
      also: formerNames('pages'),
    }),
    ...when(basesOn(), tells(NEW_NOTE, 'new-database', 'New database', 'views.new-database', more)),
    tells(NEW_NOTE, 'new-from-template', 'New note from template', 'views.pick-template', more),
    ...when(
      !viewport.touch,
      act(NEW_NOTE, 'new-web-note', 'New web page', () => void workspace.createWebsite(HERE), {
        ...more,
        also: formerNames('web'),
      }),
      act(VIEW, 'new-website', 'Open a website', () => workspace.openWebsite()),
    ),
    ...when(hiddenKinds.offers('terminal'), tells(READER, 'new-terminal', 'New terminal', 'terminal.new', own)),
    ...when(hiddenKinds.offers('remote'), tells(READER, 'new-remote', 'Remote', 'terminal.remote', own)),
    ...when(
      hiddenKinds.offers('online'),
      tells(READER, 'new-online-terminal', 'New online terminal', 'terminal.online', own),
      tells(READER, 'start-online-machine', 'Start online machine', 'terminal.machine-start', own),
      tells(READER, 'stop-online-machine', 'Stop online machine', 'terminal.machine-stop', own),
    ),
    ...when(
      links.websiteNotes,
      act(WEBSITES, 'convert-website-notes', 'Convert website notes', () => void workspace.convertWebsites(), more),
    ),
    keyed(VIEW, 'random-note', 'app.random-note', { disabled: !randomChoices().length }),
    ...importCommands(),
    tells(CONVERTS, 'convert-syntax', 'Convert syntax', 'import.convert-syntax', more),
  ]
}
function lookCommands(view?: EditorView): Command[] {
  const mode = (
    id: string,
    key: 'punctuation' | 'numbers' | 'lineNumbers' | 'rtl' | 'equationNumbers',
    on: string,
    off: string,
  ) => act(SETTINGS, id, modes[key] ? on : off, () => modes.toggle(key, view))
  const step = (id: string, label: string, key: 'width' | 'lineHeight', by: 1 | -1) =>
    act(SETTINGS, id, label, () => modes.step(key, by, view))
  const turnFrame = async () => {
    const restart = await modes.setFrame(modes.frame === 'system' ? 'orden' : 'system')
    if (restart) (await pressLoaded(settingsPart)).settings.show('appearance')
  }
  return [
    toggled(VIEW, 'reading', 'app.reading', 'Leave reading'),
    sourceRow(view),
    ...(viewport.touch ? [] : [toggled(VIEW, 'full-window', 'app.fill-tab', 'Leave full window')]),
    toggled(VIEW, 'fullscreen', 'app.fullscreen', 'Leave fullscreen'),
    ...(isDesktop ? [plain.onTop()] : []),
    mode('punctuation', 'punctuation', 'Use straight quotes', 'Use curly quotes'),
    mode('numbers', 'numbers', 'Stop numbering headings', 'Number headings'),
    mode('line-numbers', 'lineNumbers', 'Hide code line numbers', 'Show code line numbers'),
    mode('rtl', 'rtl', 'Write left to right', 'Write right to left'),
    mode('equation-numbers', 'equationNumbers', 'Stop numbering equations', 'Number equations'),
    step('wider', 'Wider writing area', 'width', 1),
    step('narrower', 'Narrower writing area', 'width', -1),
    step('looser', 'Looser line spacing', 'lineHeight', 1),
    step('tighter', 'Tighter line spacing', 'lineHeight', -1),
    ...apps(SETTINGS, 'zoom-in', 'zoom-out', 'zoom-reset'),
    ...(choosesFrame() ? [act(SETTINGS, 'window-frame', 'Window frame', () => void turnFrame())] : []),
    act(VIEW, 'themes', 'Switch theme', () => void pressLoaded(looks).then((one) => one.pickTheme())),
    ...theme.all.map(({ id, name }) =>
      act(SETTINGS, `theme:${id}`, `Theme: ${name}`, () => theme.select(id), { checked: id === theme.id }),
    ),
    ...commandRows('ai-accounts', view),
    ...SCHEME_CHOICES.map((choice) =>
      act(SETTINGS, `scheme:${choice}`, `Mode: ${SCHEME_NAMES[choice]}`, () => theme.setScheme(choice), {
        checked: choice === theme.shown,
        disabled: !theme.offers(choice),
      }),
    ),
    ...(theme.accentIsTheme ? [] : theme.accents).map(({ id, name }) =>
      act(SETTINGS, `accent:${id}`, `Accent: ${name}`, () => theme.setAccent(id), { checked: id === theme.accent }),
    ),
    ...when(
      isDesktop,
      act(READER, 'themes-folder', 'Open themes folder', () => void revealed('themes').then(() => theme.reload())),
    ),
    ...when(
      isNative,
      act(SETTINGS, 'custom-css', 'Edit custom CSS', () => void opened('customCss')),
      act(SETTINGS, 'snippets', 'Edit snippets', () => void opened('snippets')),
    ),
  ]
}
function placeCommands(view?: EditorView): Command[] {
  const { held } = workspace
  return [
    toggled(VIEW, 'sidebar', 'app.sidebar', 'Hide left sidebar', view, 'Show left sidebar'),
    ...apps(VIEW, 'files', 'reveal', 'fold-list'),
    keyed(VIEW, 'outline-panel', 'app.outline'),
    keyed(VIEW, 'search-space', 'app.search', {}, view),
    keyed(VIEW, 'links-panel', 'app.links'),
    ...(__AI__ && !viewport.touch ? [keyed(VIEW, 'ask-panel', 'app.ask')] : []),
    ...(__AI__ ? apps(VIEW, 'quick-question') : []),
    keyed(READER, 'reload-app', 'app.reload'),
    ...apps(VIEW, 'scratchpad'),
    toggled(VIEW, 'right-sidebar', 'app.right-sidebar', 'Hide right sidebar', view, 'Show right sidebar'),
    act(
      VIEW,
      'hold-panel',
      held ? 'Follow the open note' : 'Stay on this note',
      () => workspace.holdPanel(held ? null : (workspace.panelTab?.id ?? null)),
      { disabled: workspace.holdablePanel === null },
    ),
    ...apps(VIEW, 'graph'),
    ...when(
      passOn(),
      ...apps(READER, 'pass'),
      tells(READER, 'pass-lock', 'Lock Pass', 'pass.lock'),
      tells(READER, 'pass-new-login', 'New login', 'pass.new-login'),
      tells(READER, 'pass-generate', 'Generate password', 'pass.generate'),
    ),
    ...when(todosOn(), keyed(READER, 'todos', 'app.tasks')),
    ...(timeOn() ? ['tab', 'start', 'stop'] : []).map((one) => keyed(READER, `time-${one}`, `time.${one}`)),
    ...apps(VIEW, 'region-next', 'region-previous'),
    keyed(VIEW, 'spaces', 'space.switcher'),
    ...apps(VIEW, 'tab-overview'),
    keyed(VIEW, 'space-next', 'space.next'),
    keyed(VIEW, 'space-previous', 'space.previous'),
  ]
}
const MAKES: Record<string, KindName> = {
  new: 'note',
  'new-unique': 'note',
  'new-from-template': 'note',
  'new-canvas': 'canvas',
  'new-pages': 'pages',
  'new-web-note': 'web',
  'new-website': 'web',
  'new-private': 'private',
}
export function appCommands(view?: EditorView): Command[] {
  const path = workspace.active?.path
  const rows = [
    ...makeCommands(view),
    ...when(canPrint, ...apps(PRINTS, 'print')),
    ...apps(VIEW, 'close'),
    ...tabCommands(),
    ...apps(VIEW, 'back', 'forward', 'reopen'),
    act(VIEW, 'space', 'New space', () => void newSpace()),
    ...commandRows('web', view),
    ...paneCommands(),
    ...apps(READER, 'new-window', 'close-window', 'new-private'),
    keyed(VIEW, 'web-history', 'web.history', {
      label: 'Browsing history',
      disabled: viewport.touch,
      run: () => void runCommand('web.history'),
    }),
    act(
      UNDO,
      'undo-file',
      workspace.undone.label ?? 'Undo the last file change',
      () => void workspace.undoFileAction(),
      {
        disabled: !workspace.undone.label,
      },
    ),
    act(UNDO, 'redo-file', 'Redo the last file change', () => void workspace.redoFileAction(), {
      disabled: !workspace.undone.canRedo,
    }),
    ...apps(VIEW, 'settings'),
    act(READER, 'feedback', 'Send feedback', showFeedback, { also: ['feedback', 'bug', 'report'] }),
    keyed(VIEW, 'shortcuts', 'app.keys', { label: 'Shortcuts', also: ['keyboard shortcuts', 'keys'] }),
    plain.history(),
    ...commandRows('agent-undo', view),
    ...agentRows(),
    act(READER_NOTE, 'copy-uri', 'Copy link to this note', () => void copyNoteLink(), { disabled: !hasLink() }),
    ...commandRows('export-picker', view),
    ...commandRows('export', view),
    ...spaceCommands(),
    ...(__AI__ ? [act(READER, 'llm', 'Connect an LLM to your notes', () => settingsWindow().show('llm'))] : []),
    ...accountCommands(),
    act(WORDS, 'reformat', 'Tidy up this note', () => view && reformatDocument(view), {
      disabled: !view || view.state.readOnly || (!!path && !isMarkdownPath(path)),
    }),
    ...blockCommands(view),
    ...written(LINES, view),
    ...lookCommands(view),
    ...(isDesktop ? [act(READER, 'logs', 'Open the log file', () => void revealed('log'))] : []),
    plain.update(),
    plain.news(),
    plain.report(),
    plain.source(),
    ...placeCommands(view),
    ...composerCommands(view),
  ]
  return rows.filter(({ id }) => {
    const kind = MAKES[id]
    return !kind || !turnedOff(kind)
  })
}
export function paletteCommands(view?: EditorView): Command[] {
  const folded = new Set(commandRows('export', view).map((one) => one.id))
  return appCommands(view).filter((one) => !folded.has(one.id))
}
export async function runRow(id: string): Promise<boolean> {
  await commandRowsLoaded()
  const row = appCommands().find((one) => one.id === id)
  if (!row || row.disabled === true) return false
  row.run()
  return true
}
