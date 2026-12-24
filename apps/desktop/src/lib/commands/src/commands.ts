import { protection } from '../../protect/src/api'
import { copyNoteLink } from './link'
import { type EditorView, insertAiBlock, keylessCommands, type SlashBlock } from '@orden/editor'
import { reformatDocument } from '@orden/editor/reformat'
import { account } from '../../accounts/src/api'
import { busy, prompt, viewport, type MenuAction, fullscreen } from '../../ui-kit/src/api'
import { turnedOff, basesOn, hiddenKinds, type KindName, passOn, timeOn, todosOn } from '../../gates/src/api'
import { composerCommands } from './composer-commands'
import { links } from '../../link-index/src/api'
import { canPrint } from '../../export-formats/src/api'
import { canInsertPicture, canTakePhoto, insertPicture, takePhoto } from './insert-picture'
import { SLASH_LOOKS, SLASH_ORDER } from './slash-look'
import { moveTargets } from '../../tree/src/api'
import { revealPanel, workspace, agentMarks } from '../../workspace/src/api'
import { newSpace, shareSpace } from '../../spaces/src/api'
import { canShare, canShareItem, canWriteAt, shareThisFile, lockAllEntry, protectEntries } from '../../sharing/src/api'
import { archiveEntry, stackRow } from '../../row-menu/src/api'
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
import { commandRows, commandRowsLoaded, runCommand, settingsWindow } from '@orden/contracts'
import { formerNames } from '../../new-here/src/api'
import type { DialogAnswer, Reach } from '@orden/contracts'

export interface Command extends MenuAction {
  id: string
  run: (answer?: DialogAnswer, reach?: Reach) => unknown
  also?: readonly string[]
  byHand?: boolean
  ownWindow?: boolean
}
type More = Partial<Command>
const KEYLESS = new Map(
  [
    ...keylessCommands,
    ...(__AI__ ? [{ id: 'ai-block', label: 'AI block', key: null, run: insertAiBlock, on: 'text' } as const] : []),
  ].map((spec) => [spec.id, fromEditor(spec)]),
)
const entryOf = (id: string) => BY_ID.get(id) ?? KEYLESS.get(id)
export const inFront = (view?: EditorView): AppContext => ({
  view,
  palette: () => undefined,
  fullscreen: () => void fullscreen.toggle(workspace.panes),
})
export function rowOf(id: string, context: AppContext, more: More = {}): Command {
  const entry = entryOf(id)
  if (!entry) throw new Error(`no command ${id}`)
  return {
    id,
    label: entry.label(),
    hint: shortcuts.hint(id),
    command: id,
    disabled: (!!entry.desktop && !isDesktop) || !!entry.off?.(context.view),
    ...(entry.ticked ? { checked: entry.ticked(context.view) } : {}),
    run: () => entry.run?.(context),
    ...more,
  }
}
const act = (id: string, label: string, run: Command['run'], more: More = {}): Command => ({ id, label, run, ...more })
const tells = (id: string, label: string, command: string, more?: More) =>
  act(id, label, () => void runCommand(command), more)
const keyed = (id: string, key: string, more: More = {}, view?: EditorView) =>
  rowOf(key, inFront(view), { id, ...more })
const apps = (...ids: string[]) => ids.map((id) => keyed(id, `app.${id}`))
function toggled(id: string, key: string, on: string, view?: EditorView, off?: string): Command {
  const { checked, ...row } = keyed(id, key, {}, view)
  return { ...row, label: checked ? on : (off ?? row.label) }
}
export const sourceRow = (view?: EditorView) => toggled('source', 'app.source', 'Leave source mode', view)
export const plain = {
  history: () =>
    act('history', 'Version history', () => (settingsWindow().historyOpen = true), {
      disabled: !workspace.active?.path || protection.locked(workspace.active.path),
    }),
  onTop: () => act('always-on-top', 'Always on top', () => modes.toggle('alwaysOnTop'), { checked: modes.alwaysOnTop }),
  update: () => act('update', 'Check for updates', () => void updates.check(), { disabled: !isDesktop }),
  news: () => act('whats-new', "What's new", () => void updates.showNews(), { also: ['changelog', 'release notes'] }),
  report: () => act('report-issue', 'Report an issue', () => void openExternal(ISSUES_URL)),
  source: () => act('source-code', 'Source code', () => void openExternal(SOURCE_URL)),
}
export function accountCommands(): Command[] {
  if (account.unreached) return []
  if (!account.user) return [act('signin', 'Sign in', () => (account.open = true))]
  const { email } = account.user
  return [act('signout', email ? `Sign out ${email}` : 'Sign out', () => void account.leave(), { byHand: true })]
}
const opened = async (path: 'custom_css_path' | 'snippets_path') => workspace.open(await invoke<string>(path))
async function revealed(dir: 'log_dir' | 'theme_dir') {
  const path = await invoke<string>(dir)
  const { reveal } = await import('../../files-out/src/api')
  await reveal(path)
}
function importCommands(): Command[] {
  const asked = (id: string) => () => {
    settingsWindow().show('import')
    void runCommand(id)
  }
  return [
    tells('import', 'Import files', 'import.show'),
    act('import-obsidian', 'Import from Obsidian', asked('import.obsidian')),
    tells('import-notion', 'Import from Notion', 'import.notion'),
    ...(isDesktop ? [act('import-zen', 'Import from Zen', asked('import.zen'))] : []),
  ]
}
function agentRows(): Command[] {
  if (!__AI__ || !agentMarks.heard) return []
  const show = () => {
    revealPanel('ask')
    void runCommand('ai.threads')
  }
  return [act('agents', 'Agents', show), keyed('agents-stop', 'agents.stop', { ownWindow: true })]
}
function tabCommands(): Command[] {
  const tab = workspace.active
  const id = tab?.id ?? ''
  const path = tab?.path ?? null
  return [
    ...archiveEntry(path).flatMap((entry) => (entry ? [{ ...entry, id: 'archive' }] : [])),
    ...[...protectEntries(path), ...lockAllEntry()].map((row) => ({
      ...row,
      id: `protect.${row.id}`,
      ownWindow: true,
    })),
    ...apps('close-right', 'close-all', 'deselect-tab', 'deselect-all', 'duplicate-tab'),
    act('rename', 'Rename', () => void tabOps().then((ops) => ops.renameFromTab(id)), {
      disabled: !tab || !workspace.canRenameFromTab(tab) || (path !== null && !canWriteAt(path)),
    }),
    ...(tab && workspace.shownSpaces.length > 1
      ? [act('move-to-space', 'Move to space', () => void tabToSpace().then((one) => one.askSpace([id])))]
      : []),
  ]
}
function paneCommands(): Command[] {
  if (viewport.touch) return []
  const saved = workspace.layouts.all
  return [
    keyed('split-right', 'pane.split-right'),
    keyed('split-down', 'pane.split-down'),
    keyed('move-tab-pane', 'pane.move-tab'),
    keyed('focus-pane', 'pane.focus-next'),
    { ...stackRow(workspace.panes.focusedId), id: 'stack-tabs' },
    act('close-pane', 'Close this pane', () => void workspace.closePane(), { disabled: workspace.panes.count < 2 }),
    act('save-layout', 'Save layout', () => void askForLayoutName()),
    ...saved.map(({ name }) => act(`layout:${name}`, `Layout: ${name}`, () => void workspace.useLayout(name))),
    act('delete-layout', 'Delete a layout', () => void askWhichLayoutToDelete(), { disabled: !saved.length }),
  ]
}
async function askForLayoutName() {
  const name = await prompt.ask({ title: 'Name this layout', placeholder: 'Reading', confirmLabel: 'Save' })
  if (name) workspace.saveLayout(name)
}
async function askWhichLayoutToDelete() {
  const chosen = await prompt.find({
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
  act('picture', 'Picture', () => void (view && insertPicture(view)), { disabled: !canInsertPicture(view) }),
  act('photo', 'Photo', () => void (view && takePhoto(view)), { byHand: true, disabled: !canTakePhoto(view) }),
  ...commandRows('record', view),
]
export const blockCommands = (view?: EditorView): Command[] => [
  ...written(WRITTEN, view),
  ...mediaCommands(view),
  ...written(LINKED, view),
]
export function blockRows(): SlashBlock[] {
  const now = (id: string, view: EditorView) =>
    entryOf(id) ? rowOf(id, inFront(view)) : mediaCommands(view).find((one) => one.id === id)
  return blockCommands()
    .sort((one, other) => SLASH_ORDER.indexOf(one.id) - SLASH_ORDER.indexOf(other.id))
    .flatMap(({ id, label }) => {
      const look = SLASH_LOOKS.get(id)
      if (!look) return []
      return [
        {
          ...look,
          label,
          run: (view: EditorView) => void now(id, view)?.run(),
          ready: (view: EditorView) => now(id, view)?.disabled !== true,
        },
      ]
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
    const into = await prompt.find({ title: 'Move to', options: targets })
    if (!into) return
    const space = workspace.spaces.find((one) => samePath(one.root, into))
    if (space && space.id !== workspace.activeSpaceId) await (await tabToSpace()).toSpace([note.id], space.id)
    else await workspace.moveMany([path], into)
  }
  return [act('move-note', 'Move this note', () => void moved())]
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
      act(`space:${id}`, `Space: ${name}`, () => void workspace.showSpace(id), { checked: id === space.id }),
    ),
    ...(canShare(space) ? [act('share', 'Share this space', () => shareSpace(space))] : []),
    ...(isDesktop && internal.routed?.('read_tree', { root: space.root })
      ? [act('export-space', 'Export this space as Markdown and folders', exported)]
      : []),
    ...(path && canShareItem(path) ? [act('share-note', 'Share this note', () => void shareThisFile(path))] : []),
  ]
}
export function tidies(path: string | null): boolean {
  return path === null || isMarkdownPath(path)
}
function makeCommands(view?: EditorView): Command[] {
  const space = workspace.activeSpace
  const more = { disabled: space ? !canWriteAt(space.root) : false }
  const own = { ownWindow: true }
  const unsaved = workspace.active && isUnsaved(workspace.active.note) ? workspace.active : null
  return [
    ...(unsaved ? [act('save', 'Save', () => askPlace(unsaved.id), { hint: shortcuts.saveHint })] : []),
    ...apps('new', ...(todosOn() ? ['quick-add'] : [])),
    ...commandRows('send', view),
    act('new-unique', 'New unique note', () => void workspace.createUniqueNote(), more),
    act('new-canvas', 'New canvas', () => void workspace.createCanvas(), more),
    act('new-pages', 'New notebook', () => void workspace.createPages(), { ...more, also: formerNames('pages') }),
    ...(basesOn() ? [tells('new-database', 'New database', 'views.new-database', more)] : []),
    tells('new-from-template', 'New note from template', 'views.pick-template', more),
    ...(viewport.touch
      ? []
      : [
          act('new-web-note', 'New web page', () => void workspace.createWebsite(), {
            ...more,
            also: formerNames('web'),
          }),
          act('new-website', 'Open a website', () => workspace.openWebsite()),
        ]),
    ...(hiddenKinds.offers('terminal') ? [tells('new-terminal', 'New terminal', 'terminal.new', own)] : []),
    ...(hiddenKinds.offers('remote') ? [tells('new-remote', 'Remote', 'terminal.remote', own)] : []),
    ...(hiddenKinds.offers('online')
      ? [
          tells('new-online-terminal', 'New online terminal', 'terminal.online', own),
          tells('start-online-machine', 'Start online machine', 'terminal.machine-start', own),
          tells('stop-online-machine', 'Stop online machine', 'terminal.machine-stop', own),
        ]
      : []),
    ...(links.websiteNotes
      ? [act('convert-website-notes', 'Convert website notes', () => void workspace.convertWebsites(), more)]
      : []),
    keyed('random-note', 'app.random-note', { disabled: !randomChoices().length }),
    ...importCommands(),
    tells('convert-syntax', 'Convert syntax', 'import.convert-syntax', more),
  ]
}
function lookCommands(view?: EditorView): Command[] {
  const mode = (
    id: string,
    key: 'punctuation' | 'numbers' | 'lineNumbers' | 'rtl' | 'equationNumbers',
    on: string,
    off: string,
  ) => act(id, modes[key] ? on : off, () => modes.toggle(key, view))
  const step = (id: string, label: string, key: 'width' | 'lineHeight', by: 1 | -1) =>
    act(id, label, () => modes.step(key, by, view))
  const turnFrame = async () => {
    const restart = await modes.setFrame(modes.frame === 'system' ? 'orden' : 'system')
    if (restart) (await import('../../settings/src/api')).settings.show('appearance')
  }
  return [
    toggled('reading', 'app.reading', 'Leave reading'),
    sourceRow(view),
    ...(viewport.touch ? [] : [toggled('full-window', 'app.fill-tab', 'Leave full window')]),
    toggled('fullscreen', 'app.fullscreen', 'Leave fullscreen'),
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
    ...apps('zoom-in', 'zoom-out', 'zoom-reset'),
    ...(choosesFrame() ? [act('window-frame', 'Window frame', () => void turnFrame())] : []),
    act('themes', 'Switch theme', () => void import('../../theme-looks/src/api').then((one) => one.pickTheme())),
    ...theme.all.map(({ id, name }) =>
      act(`theme:${id}`, `Theme: ${name}`, () => theme.select(id), { checked: id === theme.id }),
    ),
    ...commandRows('ai-accounts', view),
    ...SCHEME_CHOICES.map((choice) =>
      act(`scheme:${choice}`, `Mode: ${SCHEME_NAMES[choice]}`, () => theme.setScheme(choice), {
        checked: choice === theme.shown,
        disabled: !theme.offers(choice),
      }),
    ),
    ...(theme.accentIsTheme ? [] : theme.accents).map(({ id, name }) =>
      act(`accent:${id}`, `Accent: ${name}`, () => theme.setAccent(id), { checked: id === theme.accent }),
    ),
    ...(isDesktop
      ? [act('themes-folder', 'Open themes folder', () => void revealed('theme_dir').then(() => theme.reload()))]
      : []),
    ...(isNative
      ? [
          act('custom-css', 'Edit custom CSS', () => void opened('custom_css_path')),
          act('snippets', 'Edit snippets', () => void opened('snippets_path')),
        ]
      : []),
  ]
}
function placeCommands(view?: EditorView): Command[] {
  const { held } = workspace
  return [
    toggled('sidebar', 'app.sidebar', 'Hide left sidebar', view, 'Show left sidebar'),
    ...apps('files', 'reveal', 'fold-list'),
    keyed('outline-panel', 'app.outline'),
    keyed('search-space', 'app.search', {}, view),
    keyed('links-panel', 'app.links'),
    ...(__AI__ && !viewport.touch ? [keyed('ask-panel', 'app.ask')] : []),
    ...(__AI__ ? apps('quick-question') : []),
    keyed('reload-app', 'app.reload'),
    ...apps('scratchpad'),
    toggled('right-sidebar', 'app.right-sidebar', 'Hide right sidebar', view, 'Show right sidebar'),
    act(
      'hold-panel',
      held ? 'Follow the open note' : 'Stay on this note',
      () => workspace.holdPanel(held ? null : (workspace.panelTab?.id ?? null)),
      { checked: held, disabled: workspace.holdablePanel === null },
    ),
    ...apps('graph'),
    ...(passOn()
      ? [
          ...apps('pass'),
          tells('pass-lock', 'Lock Pass', 'pass.lock'),
          tells('pass-new-login', 'New login', 'pass.new-login'),
          tells('pass-generate', 'Generate password', 'pass.generate'),
        ]
      : []),
    ...(todosOn() ? [keyed('todos', 'app.tasks')] : []),
    ...(timeOn() ? ['tab', 'start', 'stop'] : []).map((one) => keyed(`time-${one}`, `time.${one}`)),
    ...apps('region-next', 'region-previous'),
    keyed('spaces', 'space.switcher'),
    ...apps('tab-overview'),
    keyed('space-next', 'space.next'),
    keyed('space-previous', 'space.previous'),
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
  'new-terminal': 'terminal',
  'new-remote': 'remote',
  'new-online-terminal': 'online',
  'new-private': 'private',
}
export function appCommands(view?: EditorView): Command[] {
  const rows = [
    ...makeCommands(view),
    ...apps(...(canPrint ? ['print'] : []), 'close'),
    ...tabCommands(),
    ...apps('back', 'forward', 'reopen'),
    act('space', 'New space', () => void newSpace()),
    ...commandRows('web', view),
    ...paneCommands(),
    ...apps('new-window', 'close-window', 'new-private'),
    keyed('web-history', 'web.history', {
      label: 'Browsing history',
      disabled: viewport.touch,
      run: () => void runCommand('web.history'),
    }),
    act('undo-file', workspace.undoLabel ?? 'Undo the last file change', () => void workspace.undoFileAction(), {
      disabled: !workspace.undoLabel,
    }),
    act('redo-file', 'Redo the last file change', () => void workspace.redoFileAction(), {
      disabled: !workspace.canRedo,
    }),
    ...apps('settings'),
    act('feedback', 'Send feedback', showFeedback, { also: ['feedback', 'bug', 'report'] }),
    keyed('shortcuts', 'app.keys', { label: 'Shortcuts', also: ['keyboard shortcuts', 'keys'] }),
    plain.history(),
    ...commandRows('agent-undo', view),
    ...agentRows(),
    act('copy-uri', 'Copy link to this note', () => void copyNoteLink(), { disabled: !workspace.active?.path }),
    ...commandRows('export-picker', view),
    ...commandRows('export', view),
    ...spaceCommands(),
    ...(__AI__ ? [act('llm', 'Connect an LLM to your notes', () => settingsWindow().show('llm'))] : []),
    ...accountCommands(),
    act('reformat', 'Tidy up this note', () => view && reformatDocument(view), {
      disabled: !view || view.state.readOnly || !tidies(workspace.active?.path ?? null),
    }),
    ...blockCommands(view),
    ...written(LINES, view),
    ...lookCommands(view),
    ...(isDesktop ? [act('logs', 'Open the log file', () => void revealed('log_dir'))] : []),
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
