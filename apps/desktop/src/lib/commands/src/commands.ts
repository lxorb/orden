import { protection } from '../../protect/src/api'
import { copyNoteLink } from './link'
import { type EditorView, insertAiBlock, keylessCommands, type SlashBlock } from '@orden/editor'
import { reformatDocument } from '@orden/editor/reformat'
import { account } from '../../accounts/src/api'
import { busy, prompt, viewport, type MenuAction, DIVIDER, fullscreen } from '../../ui-kit/src/api'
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
import { archiveEntry } from '../../row-menu/src/api'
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
import type { DialogAnswer, ExportRun, Reach } from '@orden/contracts'

const opened = async (path: 'custom_css_path' | 'snippets_path') => workspace.open(await invoke<string>(path))
async function revealed(dir: 'log_dir' | 'theme_dir') {
  const path = await invoke<string>(dir)
  const { reveal } = await import('../../files-out/src/api')
  await reveal(path)
}
export function paletteCommands(view?: EditorView): Command[] {
  const folded = new Set(commandRows('export', view).map((one) => one.id))
  return appCommands(view).filter((one) => !folded.has(one.id))
}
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
export function rowOf(id: string, context: AppContext, more: Partial<Command> = {}): Command {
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
const keyed = (id: string, key: string, extra: Partial<Command> = {}, view?: EditorView): Command =>
  rowOf(key, inFront(view), { id, ...extra })
function toggled(id: string, key: string, on: string, view?: EditorView, off?: string): Command {
  const { checked, ...row } = keyed(id, key, {}, view)
  return { ...row, label: checked ? on : (off ?? row.label) }
}
export const sourceRow = (view?: EditorView) => toggled('source', 'app.source', 'Leave source mode', view)
const commanded = (id: string, label: string, command: string, extra: Partial<Command> = {}): Command => ({
  id,
  label,
  run: () => void runCommand(command),
  ...extra,
})
function importCommands(): Command[] {
  const asked = (id: string) => () => {
    settingsWindow().show('import')
    void runCommand(id)
  }
  return [
    commanded('import', 'Import files', 'import.show'),
    { id: 'import-obsidian', label: 'Import from Obsidian', run: asked('import.obsidian') },
    commanded('import-notion', 'Import from Notion', 'import.notion'),
    ...(isDesktop ? [{ id: 'import-zen', label: 'Import from Zen', run: asked('import.zen') }] : []),
  ]
}
export interface Command extends MenuAction {
  id: string
  run: (answer?: DialogAnswer, reach?: Reach) => unknown
  also?: readonly string[]
  byHand?: boolean
  ownWindow?: boolean
}
function agentRows(): Command[] {
  if (!__AI__) return []
  if (!agentMarks.heard) return []
  return [
    {
      id: 'agents',
      label: 'Agents',
      run: () => {
        revealPanel('ask')
        void runCommand('ai.threads')
      },
    },
    keyed('agents-stop', 'agents.stop', { ownWindow: true }),
  ]
}
function protectCommands(): Command[] {
  return [...protectEntries(workspace.active?.path), ...lockAllEntry()].map((row) => ({
    ...row,
    id: `protect.${row.id}`,
    ownWindow: true,
  }))
}
function archiveCommand(): Command[] {
  return archiveEntry(workspace.active?.path).flatMap((entry) =>
    entry === DIVIDER ? [] : [{ id: 'archive', label: entry.label, run: entry.run }],
  )
}
function tabCommands(): Command[] {
  const id = workspace.activeTabId ?? ''
  const tab = workspace.active
  return [
    keyed('close-right', 'app.close-right'),
    keyed('close-all', 'app.close-all'),
    keyed('deselect-tab', 'app.deselect-tab'),
    keyed('deselect-all', 'app.deselect-all'),
    keyed('duplicate-tab', 'app.duplicate-tab'),
    {
      id: 'rename',
      label: 'Rename',
      disabled: !tab || !workspace.canRenameFromTab(tab) || (tab.path !== null && !canWriteAt(tab.path)),
      run: () => void tabOps().then((ops) => ops.renameFromTab(id)),
    },
    ...(tab && workspace.shownSpaces.length > 1
      ? [
          {
            id: 'move-to-space',
            label: 'Move to space',
            run: () => void tabToSpace().then((one) => one.askSpace([id])),
          },
        ]
      : []),
  ]
}
function paneCommands(): Command[] {
  if (viewport.touch) return []
  return [
    keyed('split-right', 'pane.split-right'),
    keyed('split-down', 'pane.split-down'),
    keyed('move-tab-pane', 'pane.move-tab'),
    keyed('focus-pane', 'pane.focus-next'),
    {
      id: 'stack-tabs',
      label: workspace.stacked() ? 'Unstack tabs' : 'Stack tabs',
      checked: workspace.stacked(),
      disabled: !workspace.canStack(),
      run: () => workspace.toggleStacked(),
    },
    {
      id: 'close-pane',
      label: 'Close this pane',
      disabled: workspace.panes.count < 2,
      run: () => void workspace.closePane(),
    },
  ]
}
function layoutCommands(): Command[] {
  if (viewport.touch) return []
  const saved = workspace.layouts.all
  return [
    { id: 'save-layout', label: 'Save layout', run: () => void askForLayoutName() },
    ...saved.map((one) => ({
      id: `layout:${one.name}`,
      label: `Layout: ${one.name}`,
      run: () => void workspace.useLayout(one.name),
    })),
    {
      id: 'delete-layout',
      label: 'Delete a layout',
      disabled: !saved.length,
      run: () => void askWhichLayoutToDelete(),
    },
  ]
}
async function askForLayoutName() {
  const name = await prompt.ask({
    title: 'Name this layout',
    placeholder: 'Reading',
    confirmLabel: 'Save',
  })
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
function pictures(view?: EditorView): Command[] {
  return [
    {
      id: 'picture',
      label: 'Picture',
      disabled: !canInsertPicture(view),
      run: () => void (view && insertPicture(view)),
    },
    {
      id: 'photo',
      label: 'Photo',
      byHand: true,
      disabled: !canTakePhoto(view),
      run: () => void (view && takePhoto(view)),
    },
  ]
}
export const mediaCommands = (view?: EditorView): Command[] => [...pictures(view), ...commandRows('record', view)]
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
function moveCommand(): Command | null {
  const note = workspace.active
  const path = note?.path
  if (!path || !canWriteAt(path)) return null
  const targets = moveTargets({
    moving: path,
    tree: workspace.tree,
    spaces: workspace.shownSpaces,
    here: workspace.activeSpace?.root ?? null,
  }).filter((target) => canWriteAt(target.id))
  if (!targets.length) return null
  const moved = async (into: string) => {
    const space = workspace.spaces.find((one) => samePath(one.root, into))
    if (space && space.id !== workspace.activeSpaceId) {
      return tabToSpace().then((one) => one.toSpace([note.id], space.id))
    }
    await workspace.moveMany([path], into)
  }
  return {
    id: 'move-note',
    label: 'Move this note',
    run: () =>
      void prompt.find({ title: 'Move to', options: [...targets] }).then((into) => (into ? moved(into) : undefined)),
  }
}
const PLAIN = {
  history: () => ({
    label: 'Version history',
    disabled: !workspace.active?.path || protection.locked(workspace.active.path),
    run: () => (settingsWindow().historyOpen = true),
  }),
  'always-on-top': () => ({
    label: 'Always on top',
    checked: modes.alwaysOnTop,
    run: () => modes.toggle('alwaysOnTop'),
  }),
  update: () => ({ label: 'Check for updates', disabled: !isDesktop, run: () => void updates.check() }),
  'whats-new': () => ({
    label: "What's new",
    also: ['changelog', 'release notes'],
    run: () => void updates.showNews(),
  }),
  'report-issue': () => ({ label: 'Report an issue', run: () => void openExternal(ISSUES_URL) }),
  'source-code': () => ({ label: 'Source code', run: () => void openExternal(SOURCE_URL) }),
} satisfies Record<string, () => Omit<Command, 'id'>>
export const plainRow = (id: keyof typeof PLAIN, more: Partial<Command> = {}): Command => ({
  id,
  ...PLAIN[id](),
  ...more,
})
export function accountCommands(): Command[] {
  if (account.unreached) return []
  if (!account.user) return [{ id: 'signin', label: 'Sign in', run: () => (account.open = true) }]
  return [
    {
      id: 'signout',
      label: account.user.email ? `Sign out ${account.user.email}` : 'Sign out',
      byHand: true,
      run: () => void account.leave(),
    },
  ]
}
function spaceCommands(): Command[] {
  const space = workspace.activeSpace
  if (!space) return []
  const moving = moveCommand()
  return [
    ...(moving ? [moving] : []),
    ...(workspace.shownSpaces.length > 1
      ? workspace.shownSpaces.map((one) => ({
          id: `space:${one.id}`,
          label: `Space: ${one.name}`,
          checked: one.id === space.id,
          run: () => void workspace.showSpace(one.id),
        }))
      : []),
    ...(canShare(space) ? [{ id: 'share', label: 'Share this space', run: () => shareSpace(space) }] : []),
    ...(isDesktop && internal.routed?.('read_tree', { root: space.root })
      ? [
          {
            id: 'export-space',
            label: 'Export this space as Markdown and folders',
            run: ((answer) =>
              busy.doing(
                'Exporting',
                async () => {
                  await workspace.savingSettled()
                  const items = workspace.itemMeta.itemsOf(space.root)
                  await exportUnprotected(space, (path: string) => items[path] ?? null, answer)
                },
                'export-space',
              )) satisfies ExportRun,
          },
        ]
      : []),
    ...(canShareItem(workspace.active?.path)
      ? [
          {
            id: 'share-note',
            label: 'Share this note',
            run: () => void shareThisFile(workspace.active?.path ?? ''),
          },
        ]
      : []),
  ]
}
export function tidies(path: string | null): boolean {
  return path === null || isMarkdownPath(path)
}
export function appCommands(view?: EditorView): Command[] {
  const unsaved = workspace.active && isUnsaved(workspace.active.note) ? workspace.active : null
  const space = workspace.activeSpace
  const readOnly = space ? !canWriteAt(space.root) : false
  return without([
    ...(unsaved ? [{ id: 'save', label: 'Save', hint: shortcuts.saveHint, run: () => askPlace(unsaved.id) }] : []),
    keyed('new', 'app.new'),
    ...(todosOn() ? [keyed('quick-add', 'app.quick-add')] : []),
    ...commandRows('send', view),
    {
      id: 'new-unique',
      label: 'New unique note',
      disabled: readOnly,
      run: () => void workspace.createUniqueNote(),
    },
    {
      id: 'new-canvas',
      label: 'New canvas',
      disabled: readOnly,
      run: () => void workspace.createCanvas(),
    },
    {
      id: 'new-pages',
      label: 'New notebook',
      also: formerNames('pages'),
      disabled: readOnly,
      run: () => void workspace.createPages(),
    },
    ...(basesOn() ? [commanded('new-database', 'New database', 'views.new-database', { disabled: readOnly })] : []),
    commanded('new-from-template', 'New note from template', 'views.pick-template', {
      disabled: readOnly,
    }),
    ...(viewport.touch
      ? []
      : [
          {
            id: 'new-web-note',
            label: 'New web page',
            also: formerNames('web'),
            disabled: readOnly,
            run: () => void workspace.createWebsite(),
          },
          { id: 'new-website', label: 'Open a website', run: () => workspace.openWebsite() },
        ]),
    ...(hiddenKinds.offers('terminal')
      ? [commanded('new-terminal', 'New terminal', 'terminal.new', { ownWindow: true })]
      : []),
    ...(hiddenKinds.offers('remote')
      ? [commanded('new-remote', 'Remote', 'terminal.remote', { ownWindow: true })]
      : []),
    ...(!hiddenKinds.offers('online')
      ? []
      : [
          commanded('new-online-terminal', 'New online terminal', 'terminal.online', {
            ownWindow: true,
          }),
          commanded('start-online-machine', 'Start online machine', 'terminal.machine-start', {
            ownWindow: true,
          }),
          commanded('stop-online-machine', 'Stop online machine', 'terminal.machine-stop', {
            ownWindow: true,
          }),
        ]),
    ...(links.websiteNotes
      ? [
          {
            id: 'convert-website-notes',
            label: 'Convert website notes',
            disabled: readOnly,
            run: () => void workspace.convertWebsites(),
          },
        ]
      : []),
    keyed('random-note', 'app.random-note', { disabled: !randomChoices().length }),
    ...importCommands(),
    commanded('convert-syntax', 'Convert syntax', 'import.convert-syntax', { disabled: readOnly }),
    ...(canPrint ? [keyed('print', 'app.print')] : []),
    keyed('close', 'app.close'),
    ...archiveCommand(),
    ...protectCommands(),
    ...tabCommands(),
    keyed('back', 'app.back'),
    keyed('forward', 'app.forward'),
    keyed('reopen', 'app.reopen'),
    { id: 'space', label: 'New space', run: () => void newSpace() },
    ...commandRows('web', view),
    ...paneCommands(),
    ...layoutCommands(),
    keyed('new-window', 'app.new-window'),
    keyed('close-window', 'app.close-window'),
    keyed('new-private', 'app.new-private'),
    keyed('web-history', 'web.history', {
      label: 'Browsing history',
      disabled: viewport.touch,
      run: () => void runCommand('web.history'),
    }),
    {
      id: 'undo-file',
      label: workspace.undoLabel ?? 'Undo the last file change',
      disabled: !workspace.undoLabel,
      run: () => void workspace.undoFileAction(),
    },
    {
      id: 'redo-file',
      label: 'Redo the last file change',
      disabled: !workspace.canRedo,
      run: () => void workspace.redoFileAction(),
    },
    keyed('settings', 'app.settings'),
    {
      id: 'feedback',
      label: 'Send feedback',
      also: ['feedback', 'bug', 'report'],
      run: showFeedback,
    },
    keyed('shortcuts', 'app.keys', { label: 'Shortcuts', also: ['keyboard shortcuts', 'keys'] }),
    plainRow('history'),
    ...commandRows('agent-undo', view),
    ...agentRows(),
    {
      id: 'copy-uri',
      label: 'Copy link to this note',
      disabled: !workspace.active?.path,
      run: () => void copyNoteLink(),
    },
    ...commandRows('export-picker', view),
    ...commandRows('export', view),
    ...spaceCommands(),
    ...(__AI__ ? [{ id: 'llm', label: 'Connect an LLM to your notes', run: () => settingsWindow().show('llm') }] : []),
    ...accountCommands(),
    {
      id: 'reformat',
      label: 'Tidy up this note',
      disabled: !view || view.state.readOnly || !tidies(workspace.active?.path ?? null),
      run: () => view && reformatDocument(view),
    },
    ...blockCommands(view),
    ...written(LINES, view),
    toggled('reading', 'app.reading', 'Leave reading'),
    sourceRow(view),
    ...(viewport.touch ? [] : [toggled('full-window', 'app.fill-tab', 'Leave full window')]),
    toggled('fullscreen', 'app.fullscreen', 'Leave fullscreen'),
    ...(isDesktop ? [plainRow('always-on-top')] : []),
    {
      id: 'punctuation',
      label: modes.punctuation ? 'Use straight quotes' : 'Use curly quotes',
      run: () => modes.toggle('punctuation', view),
    },
    {
      id: 'numbers',
      label: modes.numbers ? 'Stop numbering headings' : 'Number headings',
      run: () => modes.toggle('numbers', view),
    },
    {
      id: 'line-numbers',
      label: modes.lineNumbers ? 'Hide code line numbers' : 'Show code line numbers',
      run: () => modes.toggle('lineNumbers', view),
    },
    {
      id: 'rtl',
      label: modes.rtl ? 'Write left to right' : 'Write right to left',
      run: () => modes.toggle('rtl', view),
    },
    {
      id: 'equation-numbers',
      label: modes.equationNumbers ? 'Stop numbering equations' : 'Number equations',
      run: () => modes.toggle('equationNumbers', view),
    },
    { id: 'wider', label: 'Wider writing area', run: () => modes.step('width', 1, view) },
    { id: 'narrower', label: 'Narrower writing area', run: () => modes.step('width', -1, view) },
    { id: 'looser', label: 'Looser line spacing', run: () => modes.step('lineHeight', 1, view) },
    { id: 'tighter', label: 'Tighter line spacing', run: () => modes.step('lineHeight', -1, view) },
    keyed('zoom-in', 'app.zoom-in'),
    keyed('zoom-out', 'app.zoom-out'),
    keyed('zoom-reset', 'app.zoom-reset'),
    ...(choosesFrame()
      ? [
          {
            id: 'window-frame',
            label: 'Window frame',
            run: () =>
              void modes.setFrame(modes.frame === 'system' ? 'orden' : 'system').then((restart) => {
                if (restart) void import('../../settings/src/api').then((one) => one.settings.show('appearance'))
              }),
          },
        ]
      : []),
    {
      id: 'themes',
      label: 'Switch theme',
      run: () => void import('../../theme-looks/src/api').then((one) => one.pickTheme()),
    },
    ...theme.all.map((item) => ({
      id: `theme:${item.id}`,
      label: `Theme: ${item.name}`,
      checked: item.id === theme.id,
      run: () => theme.select(item.id),
    })),
    ...commandRows('ai-accounts', view),
    ...SCHEME_CHOICES.map((choice) => ({
      id: `scheme:${choice}`,
      label: `Mode: ${SCHEME_NAMES[choice]}`,
      checked: choice === theme.shown,
      disabled: !theme.offers(choice),
      run: () => theme.setScheme(choice),
    })),
    ...(theme.accentIsTheme
      ? []
      : theme.accents.map((swatch) => ({
          id: `accent:${swatch.id}`,
          label: `Accent: ${swatch.name}`,
          checked: swatch.id === theme.accent,
          run: () => theme.setAccent(swatch.id),
        }))),
    ...(isDesktop
      ? [
          {
            id: 'themes-folder',
            label: 'Open themes folder',
            run: () => void revealed('theme_dir').then(() => theme.reload()),
          },
        ]
      : []),
    ...(isNative
      ? [
          { id: 'custom-css', label: 'Edit custom CSS', run: () => void opened('custom_css_path') },
          { id: 'snippets', label: 'Edit snippets', run: () => void opened('snippets_path') },
        ]
      : []),
    ...(isDesktop ? [{ id: 'logs', label: 'Open the log file', run: () => void revealed('log_dir') }] : []),
    plainRow('update'),
    plainRow('whats-new'),
    plainRow('report-issue'),
    plainRow('source-code'),
    toggled('sidebar', 'app.sidebar', 'Hide left sidebar', view, 'Show left sidebar'),
    keyed('files', 'app.files'),
    keyed('reveal', 'app.reveal'),
    keyed('fold-list', 'app.fold-list'),
    keyed('outline-panel', 'app.outline'),
    keyed('search-space', 'app.search', {}, view),
    keyed('links-panel', 'app.links'),
    ...(__AI__ && !viewport.touch ? [keyed('ask-panel', 'app.ask')] : []),
    ...(__AI__ ? [keyed('quick-question', 'app.quick-question')] : []),
    keyed('reload-app', 'app.reload'),
    keyed('scratchpad', 'app.scratchpad'),
    toggled('right-sidebar', 'app.right-sidebar', 'Hide right sidebar', view, 'Show right sidebar'),
    {
      id: 'hold-panel',
      label: workspace.held ? 'Follow the open note' : 'Stay on this note',
      checked: workspace.held,
      disabled: workspace.holdablePanel === null,
      run: () => workspace.holdPanel(workspace.held ? null : (workspace.panelTab?.id ?? null)),
    },
    keyed('graph', 'app.graph'),
    ...(!passOn()
      ? []
      : [
          keyed('pass', 'app.pass'),
          commanded('pass-lock', 'Lock Pass', 'pass.lock'),
          commanded('pass-new-login', 'New login', 'pass.new-login'),
          commanded('pass-generate', 'Generate password', 'pass.generate'),
        ]),
    ...(todosOn() ? [keyed('todos', 'app.tasks')] : []),
    ...(timeOn()
      ? [keyed('time-tab', 'time.tab'), keyed('time-start', 'time.start'), keyed('time-stop', 'time.stop')]
      : []),
    keyed('region-next', 'app.region-next'),
    keyed('region-previous', 'app.region-previous'),
    keyed('spaces', 'space.switcher'),
    keyed('tab-overview', 'app.tab-overview'),
    keyed('space-next', 'space.next'),
    keyed('space-previous', 'space.previous'),
    ...composerCommands(view),
  ])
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
function without(rows: Command[]): Command[] {
  return rows.filter((row) => {
    const kind = MAKES[row.id]
    return !kind || !turnedOff(kind)
  })
}
export async function runRow(id: string): Promise<boolean> {
  await commandRowsLoaded()
  const row = appCommands().find((one) => one.id === id)
  if (!row || row.disabled === true) return false
  row.run()
  return true
}
