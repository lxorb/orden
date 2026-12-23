import { protection } from '../../protect/src/api'
import { copyNoteLink } from './link'
import {
  deleteLine,
  duplicateBlock,
  EditorView,
  expandSelection,
  findNext,
  findPrevious,
  focusHere,
  foldHeadings,
  foldLess,
  foldMore,
  inCell,
  insertCallout,
  insertAiBlock,
  insertChart,
  insertCodeFence,
  insertComment,
  insertFootnote,
  insertHorizontalRule,
  insertLink,
  insertMathBlock,
  insertPageBreak,
  insertTableToEdit,
  insertLineAbove,
  insertToc,
  joinLines,
  lowerCase,
  moveBlockDown,
  moveBlockUp,
  pastePlain,
  redoEdit,
  reverseLines,
  runHere,
  selectWord,
  setHeading,
  shiftHeading,
  shrinkSelection,
  type SlashBlock,
  sortLines,
  takesHere,
  titleCase,
  toggleBulletList,
  toggleFold,
  toggleOrderedList,
  toggleQuote,
  toggleTaskList,
  toggleWrap,
  undoEdit,
  unfoldEverything,
  upperCase,
  type WritingCommand,
} from '@orden/editor'
import { reformatDocument } from '@orden/editor/reformat'
import { account } from '../../accounts/src/api'
import { busy, prompt, viewport, type MenuAction, DIVIDER, fullscreen } from '../../ui-kit/src/api'
import { turnedOff, basesOn, hiddenKinds, type KindName, passOn, timeOn, todosOn } from '../../gates/src/api'
import { composerCommands } from './composer-commands'
import { links } from '../../link-index/src/api'
import { canPrint, printable } from '../../export-formats/src/api'
import { canInsertPicture, canTakePhoto, insertPicture, takePhoto } from './insert-picture'
import { SLASH_LOOKS, SLASH_ORDER } from './slash-look'
import { moveTargets } from '../../tree/src/api'
import { closeAfterLabel } from '../../panes/src/api'
import { revealPanel, workspace, agentMarks } from '../../workspace/src/api'
import { newSpace, shareSpace } from '../../spaces/src/api'
import { canShare, canShareItem, canWriteAt, shareThisFile, lockAllEntry, protectEntries } from '../../sharing/src/api'
import { archiveEntry } from '../../row-menu/src/api'
import { updates, ISSUES_URL, SOURCE_URL } from '../../updates/src/api'
import { choosesFrame, modes } from '../../modes/src/api'
import { runEntry, shortcuts } from '../../shortcuts/src/api'
import { internal, invoke, isDesktop, isNative, openExternal, isMarkdownPath, samePath } from '../../platform/src/api'
import { exportUnprotected } from './space-out'
import { SCHEME_CHOICES, SCHEME_NAMES } from '../../theme-looks/src/api'
import { theme } from '../../theme/src/api'
import { isUnsaved } from '../../documents/src/api'
import { askPlace } from '../../save-place/src/api'
import { tabOps, tabToSpace } from '../../tab-strip/src/api'
import { openRandomNote, randomChoices } from './random-note'
import { showFeedback } from '../../surfaces/src/api'
import { commandRows, commandRowsLoaded, formerNames, runCommand, settingsWindow } from '@orden/contracts'
import type { DialogAnswer, ExportRun, Reach } from '@orden/contracts'

async function openCustomCss() {
  if (!isNative) return
  const path = await invoke<string>('custom_css_path')
  await workspace.open(path)
}
async function openSnippets() {
  if (!isNative) return
  const path = await invoke<string>('snippets_path')
  await workspace.open(path)
}
export function paletteCommands(view?: EditorView): Command[] {
  const folded = new Set(commandRows('export', view).map((one) => one.id))
  return appCommands(view).filter((one) => !folded.has(one.id))
}
const entry = (id: string, view?: EditorView) => () =>
  void runEntry(id, {
    view,
    palette: () => undefined,
    fullscreen: () => void fullscreen.toggle(workspace.panes),
  })
const keyed = (id: string, label: string, key: string, extra: Partial<Command> = {}, view?: EditorView): Command => ({
  id,
  label,
  hint: shortcuts.hint(key),
  run: entry(key, view),
  ...extra,
})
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
async function openLog() {
  if (!isDesktop) return
  const path = await invoke<string>('log_dir')
  const { reveal } = await import('../../files-out/src/api')
  await reveal(path)
}
async function openThemesFolder() {
  if (!isDesktop) return
  const dir = await invoke<string>('theme_dir')
  const { reveal } = await import('../../files-out/src/api')
  await reveal(dir)
  await theme.reload()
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
    keyed('agents-stop', 'Stop agents', 'agents.stop', { ownWindow: true }),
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
    {
      id: 'close-right',
      label: closeAfterLabel(),
      hint: shortcuts.hint('app.close-right'),
      disabled: workspace.closesAround(id, 'right') === 0,
      run: () => void workspace.closeAround(id, 'right'),
    },
    {
      id: 'close-all',
      label: 'Close all tabs',
      hint: shortcuts.hint('app.close-all'),
      disabled: workspace.closesAround(id, 'all') === 0,
      run: () => void workspace.closeAround(id, 'all'),
    },
    keyed('deselect-tab', 'Deselect tab', 'app.deselect-tab', { disabled: !tab }),
    keyed('deselect-all', 'Deselect all tabs', 'app.deselect-all', {
      disabled: !workspace.tabs.some((one) => workspace.panes.at(one.paneId)),
    }),
    keyed('duplicate-tab', 'Duplicate tab', 'app.duplicate-tab', {
      disabled: !tab || !workspace.canDuplicateTab(tab),
    }),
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
    keyed('split-right', 'Split right', 'pane.split-right', {
      disabled: !workspace.canSplit('row'),
    }),
    keyed('split-down', 'Split down', 'pane.split-down', {
      disabled: !workspace.canSplit('column'),
    }),
    keyed('move-tab-pane', 'Move to other pane', 'pane.move-tab', {
      disabled: !workspace.canMoveToOtherPane(workspace.activeTabId ?? ''),
    }),
    keyed('focus-pane', 'Other pane', 'pane.focus-next', { disabled: workspace.panes.count < 2 }),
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
function lineCommands(view?: EditorView): Command[] {
  const row = (id: string, label: string, disabled: boolean, run: (view: EditorView) => void): Command => ({
    id,
    label,
    hint: shortcuts.hint(id),
    disabled,
    run: () => view && run(view),
  })
  const over = (id: string, label: string, command: (view: EditorView) => boolean, writes = true): Command =>
    row(id, label, !view || (writes && view.state.readOnly), (one) => {
      command(one)
      focusHere(one)
    })
  const onBlock = (id: string, label: string, command: (view: EditorView) => boolean): Command => ({
    ...over(id, label, command),
    disabled: !view || view.state.readOnly || inCell(view),
  })
  const pick = (id: string, label: string, command: WritingCommand): Command =>
    row(id, label, !view, (one) => runHere(one, command))
  const write = (id: string, label: string, command: WritingCommand): Command =>
    row(id, label, !view || !takesHere(view, command), (one) => runHere(one, command))
  return [
    over('view.fold', 'Fold', toggleFold, false),
    over('view.fold-all', 'Fold everything', foldHeadings, false),
    over('view.fold-more', 'Fold more', foldMore, false),
    over('view.fold-less', 'Fold less', foldLess, false),
    over('view.unfold-all', 'Unfold everything', unfoldEverything, false),
    pick('edit.expand-selection', 'Expand the selection', expandSelection),
    pick('edit.shrink-selection', 'Shrink the selection', shrinkSelection),
    pick('edit.select-word', 'Select the word, then the next', selectWord),
    write('edit.insert-line-above', 'Insert a line above', insertLineAbove),
    write('edit.delete-line', 'Delete the line', deleteLine),
    write('edit.join-lines', 'Join the lines', joinLines),
    write('edit.sort-lines', 'Sort the lines', sortLines),
    write('edit.reverse-lines', 'Reverse the lines', reverseLines),
    write('edit.upper-case', 'Upper case', upperCase),
    write('edit.lower-case', 'Lower case', lowerCase),
    write('edit.title-case', 'Title case', titleCase),
    onBlock('edit.duplicate-block', 'Duplicate the block', duplicateBlock),
    onBlock('edit.move-block-up', 'Move the block up', moveBlockUp),
    onBlock('edit.move-block-down', 'Move the block down', moveBlockDown),
    over('edit.undo', 'Undo', undoEdit),
    over('edit.redo', 'Redo', redoEdit),
    write('format.inline-math', 'Inline math', toggleWrap('$')),
    write('format.superscript', 'Superscript', toggleWrap('^')),
    write('format.subscript', 'Subscript', toggleWrap('~')),
    over('edit.paste-plain', 'Paste as plain text', pastePlain),
    over('edit.find-next', 'Find next', findNext, false),
    over('edit.find-previous', 'Find previous', findPrevious, false),
  ]
}
interface Block {
  id: string
  label: () => string
  apply: (view?: EditorView) => void
  ready: (view: EditorView | undefined) => boolean
  byHand?: boolean
}
function block(id: string, label: () => string, command: WritingCommand): Block {
  return {
    id,
    label,
    apply: (view) => view && runHere(view, command),
    ready: (view) => !!view && takesHere(view, command),
  }
}
const WRITTEN: Block[] = [
  ...[1, 2, 3, 4, 5, 6].map((level) =>
    block(`paragraph.heading-${level}`, () => `Heading ${level}`, setHeading(level)),
  ),
  block('paragraph.body', () => 'Paragraph', setHeading(0)),
  block('paragraph.heading-up', () => 'One heading level up', shiftHeading(1)),
  block('paragraph.heading-down', () => 'One heading level down', shiftHeading(-1)),
  {
    id: 'paragraph.table',
    label: () => 'Table',
    apply: (view) => {
      if (view) insertTableToEdit(view)
    },
    ready: (view) => !!view && !view.state.readOnly && !inCell(view),
  },
  block('paragraph.code-block', () => 'Code block', insertCodeFence),
  block('paragraph.quote', () => 'Quote', toggleQuote),
  block('paragraph.math-block', () => 'Math block', insertMathBlock),
  block('paragraph.chart', () => 'Chart', insertChart),
  ...(__AI__ ? [block('ai-block', () => 'AI block', insertAiBlock)] : []),
  block('paragraph.callout', () => 'Callout', insertCallout),
  block('paragraph.bullet-list', () => 'Bulleted list', toggleBulletList),
  block('paragraph.ordered-list', () => 'Numbered list', toggleOrderedList),
  block('paragraph.task-list', () => 'Task list', toggleTaskList),
  {
    id: 'picture',
    label: () => 'Picture',
    apply: (view) => {
      if (view) void insertPicture(view)
    },
    ready: (view) => canInsertPicture(view),
  },
  {
    id: 'photo',
    label: () => 'Photo',
    apply: (view) => {
      if (view) void takePhoto(view)
    },
    ready: (view) => canTakePhoto(view),
    byHand: true,
  },
]
const LINKED: Block[] = [
  block('format.link', () => 'Link', insertLink),
  block('paragraph.footnote', () => 'Footnote', insertFootnote),
  block('paragraph.toc', () => 'Table of contents', insertToc),
  block('format.comment', () => 'Comment', insertComment),
  block('paragraph.rule', () => 'Horizontal rule', insertHorizontalRule),
  block('page-break', () => 'Page break', insertPageBreak),
]
function recorded(view?: EditorView): Block[] {
  return commandRows('record', view).map((row) => ({
    id: row.id,
    label: () => row.label,
    apply: (target) => {
      const ran = target === view ? row : commandRows('record', target).find((one) => one.id === row.id)
      ran?.run()
    },
    ready: (target) =>
      (target === view ? row : commandRows('record', target).find((one) => one.id === row.id))?.disabled !== true,
    byHand: row.byHand === true,
  }))
}
function blocks(view?: EditorView): Block[] {
  return [...WRITTEN, ...recorded(view), ...LINKED]
}
export function blockCommands(view?: EditorView): Command[] {
  return blocks(view).map((one) => {
    const hint = shortcuts.hint(one.id)
    return {
      id: one.id,
      label: one.label(),
      ...(hint === undefined ? {} : { hint }),
      ...(one.byHand === true ? { byHand: true } : {}),
      disabled: !one.ready(view),
      run: () => one.apply(view),
    }
  })
}
export function blockRows(): SlashBlock[] {
  return blocks()
    .sort((one, other) => SLASH_ORDER.indexOf(one.id) - SLASH_ORDER.indexOf(other.id))
    .flatMap((one) => {
      const look = SLASH_LOOKS.get(one.id)
      if (!look) return []
      return [
        {
          label: one.label(),
          run: one.apply,
          group: look.group,
          icon: look.icon,
          ...(look.markdown ? { markdown: look.markdown } : {}),
          ready: one.ready,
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
function accountCommands(): Command[] {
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
const shut = () => protection.locked(workspace.active?.path)
export function appCommands(view?: EditorView): Command[] {
  const unsaved = workspace.active && isUnsaved(workspace.active.note) ? workspace.active : null
  const space = workspace.activeSpace
  const readOnly = space ? !canWriteAt(space.root) : false
  return without([
    ...(unsaved ? [{ id: 'save', label: 'Save', hint: shortcuts.saveHint, run: () => askPlace(unsaved.id) }] : []),
    { id: 'new', label: 'New note', hint: shortcuts.hint('app.new'), run: entry('app.new') },
    ...(todosOn() ? [keyed('quick-add', 'Add task', 'app.quick-add')] : []),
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
    {
      id: 'random-note',
      label: 'Random note',
      hint: shortcuts.hint('app.random-note'),
      disabled: !randomChoices().length,
      run: () => openRandomNote(),
    },
    ...importCommands(),
    commanded('convert-syntax', 'Convert syntax', 'import.convert-syntax', { disabled: readOnly }),
    ...(canPrint
      ? [
          {
            id: 'print',
            label: 'Print',
            hint: shortcuts.hint('app.print'),
            disabled: !printable(workspace.active?.kind) || shut(),
            run: () => void runCommand('export.print'),
          },
        ]
      : []),
    keyed('close', 'Close note', 'app.close'),
    ...archiveCommand(),
    ...protectCommands(),
    ...tabCommands(),
    keyed('back', 'Back', 'app.back', { disabled: !workspace.active?.canGoBack }),
    keyed('forward', 'Forward', 'app.forward', { disabled: !workspace.active?.canGoForward }),
    keyed('reopen', 'Reopen closed tab', 'app.reopen', { disabled: !workspace.closed.any }),
    { id: 'space', label: 'New space', run: () => void newSpace() },
    ...commandRows('web', view),
    ...paneCommands(),
    ...layoutCommands(),
    keyed('new-window', 'New window', 'app.new-window', { disabled: !isDesktop }),
    keyed('close-window', 'Close window', 'app.close-window', { disabled: !isDesktop }),
    keyed('new-private', 'New private tab', 'app.new-private', {
      disabled: !isDesktop || viewport.touch,
    }),
    {
      id: 'web-history',
      label: 'Browsing history',
      hint: shortcuts.hint('web.history'),
      disabled: viewport.touch,
      run: () => void runCommand('web.history'),
    },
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
    keyed('settings', 'Settings', 'app.settings'),
    {
      id: 'feedback',
      label: 'Send feedback',
      also: ['feedback', 'bug', 'report'],
      run: showFeedback,
    },
    keyed('shortcuts', 'Shortcuts', 'app.keys', { also: ['keyboard shortcuts', 'keys'] }),
    {
      id: 'history',
      label: 'Version history',
      disabled: !workspace.active?.path || shut(),
      run: () => (settingsWindow().historyOpen = true),
    },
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
    ...lineCommands(view),
    keyed('reading', workspace.active?.reading ? 'Leave reading' : 'Reading', 'app.reading', {
      disabled: workspace.active?.kind !== 'note',
    }),
    keyed('source', modes.sourceIn(view) ? 'Leave source mode' : 'Source mode', 'app.source', {}, view),
    ...(viewport.touch
      ? []
      : [
          keyed('full-window', workspace.panes.fills === null ? 'Full window' : 'Leave full window', 'app.fill-tab', {
            disabled: workspace.panes.fills === null && !workspace.activeTabId,
          }),
        ]),
    keyed('fullscreen', fullscreen.on ? 'Leave fullscreen' : 'Fullscreen', 'app.fullscreen'),
    ...(isDesktop
      ? [
          {
            id: 'always-on-top',
            label: 'Always on top',
            checked: modes.alwaysOnTop,
            run: () => modes.toggle('alwaysOnTop'),
          },
        ]
      : []),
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
    keyed('zoom-in', 'Zoom in', 'app.zoom-in'),
    keyed('zoom-out', 'Zoom out', 'app.zoom-out'),
    keyed('zoom-reset', 'Actual size', 'app.zoom-reset'),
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
    ...(isDesktop ? [{ id: 'themes-folder', label: 'Open themes folder', run: () => void openThemesFolder() }] : []),
    ...(isNative
      ? [
          { id: 'custom-css', label: 'Edit custom CSS', run: () => void openCustomCss() },
          { id: 'snippets', label: 'Edit snippets', run: () => void openSnippets() },
        ]
      : []),
    ...(isDesktop ? [{ id: 'logs', label: 'Open the log file', run: () => void openLog() }] : []),
    {
      id: 'update',
      label: 'Check for updates',
      disabled: !isDesktop,
      run: () => void updates.check(),
    },
    { id: 'whats-new', label: "What's new", also: ['changelog', 'release notes'], run: () => void updates.showNews() },
    { id: 'report-issue', label: 'Report an issue', run: () => void openExternal(ISSUES_URL) },
    { id: 'source-code', label: 'Source code', run: () => void openExternal(SOURCE_URL) },
    keyed('sidebar', workspace.panel ? 'Hide left sidebar' : 'Show left sidebar', 'app.sidebar'),
    keyed('files', 'Files', 'app.files'),
    keyed('reveal', 'Show in the file list', 'app.reveal', { disabled: !workspace.active?.path }),
    keyed('fold-list', 'Collapse the file list', 'app.fold-list', {
      disabled: !workspace.unfolded,
    }),
    keyed('outline-panel', 'Outline', 'app.outline'),
    {
      id: 'search-space',
      label: 'Search this space',
      hint: shortcuts.hint('app.search'),
      run: entry('app.search', view),
    },
    keyed('links-panel', 'Links', 'app.links'),
    ...(__AI__ && !viewport.touch ? [keyed('ask-panel', 'Ask', 'app.ask')] : []),
    ...(__AI__ ? [keyed('quick-question', 'Quick question', 'app.quick-question')] : []),
    keyed('reload-app', 'Reload Orden', 'app.reload'),
    keyed('scratchpad', 'Scratchpad', 'app.scratchpad'),
    keyed(
      'right-sidebar',
      workspace.openOn('right') ? 'Hide right sidebar' : 'Show right sidebar',
      'app.right-sidebar',
      { disabled: !workspace.right.length },
    ),
    {
      id: 'hold-panel',
      label: workspace.held ? 'Follow the open note' : 'Stay on this note',
      checked: workspace.held,
      disabled: workspace.holdablePanel === null,
      run: () => workspace.holdPanel(workspace.held ? null : (workspace.panelTab?.id ?? null)),
    },
    keyed('graph', 'Graph', 'app.graph'),
    ...(!passOn()
      ? []
      : [
          keyed('pass', 'Pass', 'app.pass'),
          commanded('pass-lock', 'Lock Pass', 'pass.lock'),
          commanded('pass-new-login', 'New login', 'pass.new-login'),
          commanded('pass-generate', 'Generate password', 'pass.generate'),
        ]),
    ...(todosOn()
      ? [
          {
            id: 'todos',
            label: 'Todos',
            hint: shortcuts.hint('app.tasks'),
            run: entry('app.tasks'),
          },
        ]
      : []),
    ...(timeOn()
      ? [
          keyed('time-tab', 'Open time tracker', 'time.tab'),
          keyed('time-start', 'Start timer', 'time.start'),
          keyed('time-stop', 'Stop timer', 'time.stop'),
        ]
      : []),
    keyed('region-next', 'Next section', 'app.region-next'),
    keyed('region-previous', 'Previous section', 'app.region-previous'),
    keyed('spaces', 'Spaces', 'space.switcher'),
    keyed('tab-overview', 'Tabs', 'app.tab-overview'),
    keyed('space-next', 'Next space', 'space.next', { disabled: workspace.shownSpaces.length < 2 }),
    keyed('space-previous', 'Previous space', 'space.previous', {
      disabled: workspace.shownSpaces.length < 2,
    }),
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
