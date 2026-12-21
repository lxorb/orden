import {
  registerAgentTabKind,
  registerAgentVerbs,
  registerCommand,
  registerHearing,
  registerCommandRows,
  commandRowsLoaded,
  registered,
  registerCommands,
  providePort,
  registerFeature,
  registerSettingFields,
  registerSettingsPart,
  registerSidebarPart,
  registerSurfaces,
  registerTabKind,
  runCommand,
  whenPortProvided,
  OPENCODE_GROUPS,
} from '@orden/contracts'
import { loadFind, loadLineCommands, setBlocks, setListScrollbar } from '@orden/editor'
import { askPart, loadRewriteSheet, rewritingStore } from './ai-chat/src/api'
import { outlinePart } from './pages/src/api'
import { scratchpadPart } from './scratchpad/src/api'
import { iconChoice } from './icon-picker/src/api'
import type { Todo } from './tasks-model/src/api'
import { serveLinks } from './link-index/src/api'
import { loadSearchPanel, search, searchFrom, searchSpace, showSearch } from './search/src/api'
import { overlayScrollbar, partView, reloadWhen } from './ui-kit/src/api'
import { samePath, breathe, isDesktop } from './platform/src/api'
import { hiddenKinds } from './gates/src/api'
import { loadSettingsPanel, settings } from './settings/src/api'
import { paletteDoor } from './palette/src/api'
import { loadPrivateMark, loadWebTab, siteDropping, webDataSheet } from './web-tab/src/api'
import { warmCalls } from './accounts/src/api'
import { focusEditor, noteCovers, notices, paneMoves } from './workspace/src/api'
import { previewCards, surfacesWarm } from './pane-tree/src/api'
import { startup } from './launch/src/api'
import {
  contextMenu,
  fillBar,
  findBar,
  formatBar,
  joinSheet,
  linksPanel,
  promptSheet,
  quickAddSheet,
  readingSurface,
  registerTabSurfaces,
  searchPanel,
  sheets,
  signInSheet,
  spacePickerDialog,
  spacesMenu,
  undoToastNotice,
} from './surfaces/src/api'

const archiving = () => import('./archive/src/api')
serveLinks({
  html: async (text, path) => {
    const [{ readingHtml }, { theme }, { trustsHtmlAt }] = await Promise.all([
      import('./reading/src/api'),
      import('./theme/src/api'),
      import('./sharing/src/api'),
    ])
    return readingHtml({ text, path }, theme.current, trustsHtmlAt(path))
  },
  files: async () => (await import('./reading/src/api')).drawFile,
  bases: async () => (await (await import('./views/src/api')).baseMounting()).mountBase,
  plane: async (note) => {
    const [{ CanvasStore }, { workspace }] = await Promise.all([
      import('./canvas/src/api'),
      import('./workspace/src/api'),
    ])
    const doc = workspace.documents.find((one) => one === note)
    return doc ? CanvasStore.drawing(doc, workspace.tabs) : null
  },
  search: searchSpace,
})
providePort('search', { panel: search, show: showSearch, fromView: searchFrom })
providePort('settings.window', settings)
if (__AI__)
  providePort('settings.ask', {
    ask: async (system, said) => {
      const { ai, complete } = await import('./ai-providers/src/api')
      const provider = ai.providerFor('ask')
      if (!provider) return null
      return await complete({
        provider,
        model: provider.model,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: said },
        ],
      })
    },
  })
providePort('shell.sheets', sheets)
providePort('shell.focus', { editor: focusEditor })
providePort('shell.notice', {
  say: (words) => {
    void notices().then(({ gateNote }) => gateNote.show(words))
  },
})
providePort('icons.choice', iconChoice)
if (__ORDEN_APP__ === 'orden')
  providePort('quick-add.show', {
    show: (prefill = {}) => {
      void quickAddSheet.ask()
      void import('./quick-add/src/api').then(({ quickAdd }) => quickAdd.show(prefill))
    },
  })
registerSurfaces({
  graph: () => import('./graph-view/src/api').then((one) => one.loadGraph()),
  settings: () => Promise.all([loadSettingsPanel(), registered()]).then(([one]) => one),
  reading: () => import('./reading/src/api').then((one) => one.loadReading()),
  'find-bar': () => import('./reading/src/api').then((one) => ({ default: one.FindBar })),
  import: () => import('./import/src/api').then((one) => one.loadImportSheet()),
  'recording-pill': () => import('./dictation/src/api').then((one) => one.loadRecordingPill()),
  overview: () => import('./overview/src/api').then((one) => one.loadOverview()),
  'search-panel': loadSearchPanel,
  links: () => import('./links-panel/src/api').then((one) => one.loadLinksPanel()),
})
if (__AI__) registerSidebarPart(askPart)
if (__AI__)
  providePort('todos.ai', {
    run: async (todo, space) => (await (await import('./ai-chat/src/api')).todoWithAi()).doWithAi(todo as Todo, space),
  })
registerSidebarPart(outlinePart)
registerSidebarPart(scratchpadPart)
if (__ORDEN_APP__ === 'orden')
  registerSidebarPart({ id: 'tasks', toTab: () => runCommand('views.todos').then(() => undefined) })
if (__ORDEN_APP__ === 'orden') registerFeature(() => import('./quick-add/src/api'))
registerTabKind('view', async () => (await import('./views/src/api')).viewTabKind)
whenPortProvided('workspace.view', (view) =>
  view.follow((op) => {
    const tree = view.tree
    if (op.op !== 'moved' || op.kind === 'space' || !op.root || !tree || op.heard) return
    const root = op.root
    if (!samePath(root, view.activeRoot ?? '')) return
    return (async () => {
      const { orderMoved } = await import('./views/src/api')
      await orderMoved(tree, root, op.from, op.to)
    })().catch(() => undefined)
  }),
)
if (__AI__) registerCommand('app.quick-question', async () => (await import('./ai-chat/src/api')).askQuickly)
registerCommand('app.scratchpad', async () => (await import('./scratchpad/src/api')).toggleScratchpad)
for (const row of ['random-note', 'print']) {
  registerCommand(`app.${row}`, async () => {
    const { runRow } = await import('./commands/src/api')
    return () => void runRow(row)
  })
}
if (__AI__)
  for (const group of OPENCODE_GROUPS)
    registerSettingFields({
      section: 'opencode',
      group,
      load: async () => (await (await import('./ai-sidebar/src/api')).openCodeSettings()).fieldsIn(group),
    })
if (__AI__)
  registerSettingsPart({
    section: 'ai',
    card: false,
    shown: () => true,
    load: async () => (await import('./ai-sidebar/src/api')).aiPane(),
  })
registerCommands('import.', async () => (await import('./import/src/api')).importCommands)
registerCommands('views.', async () => (await import('./views/src/api')).viewCommands)
registerCommands('export.', async () => (await import('./export/src/api')).exportRuns)
providePort('commands.app', {
  rows: async (view) => {
    const { appCommands } = await import('./commands/src/api')
    return appCommands(view as Parameters<typeof appCommands>[0])
  },
})
providePort('editor.menu', {
  show: (event: MouseEvent, view, path) =>
    void Promise.all([import('./editor-menu/src/api'), commandRowsLoaded()]).then(([one]) =>
      one.showEditorMenu(event, view as Parameters<typeof one.showEditorMenu>[1], path),
    ),
})
if (__AI__) registerCommandRows('ai-accounts', async () => (await import('./ai-providers/src/api')).accountRows)
registerCommandRows('record', async () => (await import('./dictation/src/api')).recordRows)
setListScrollbar((list, host) => {
  const bar = overlayScrollbar(list, host)
  return () => bar.stop()
})
registerCommandRows('transcribe', async () => (await import('./dictation/src/api')).transcribeRows)
if (__AI__) registerCommandRows('rewrite', async () => (await rewritingStore()).rewriteRows)
registerTabSurfaces({
  canvas: () => import('./canvas/src/api').then((one) => one.loadCanvas()),
  view: () => import('./views/src/api').then((one) => one.loadViewTab()),
  'import-tab': () => import('./import/src/api').then((one) => one.loadImportTab()),
  pages: () => import('./pages/src/api').then((one) => one.loadPages()),
  ...(__ORDEN_APP__ === 'orden'
    ? {
        channel: () => import('./chats-client/src/api').then((one) => one.loadChatTab()),
        time: () => import('./time/src/api').then((one) => one.loadTimeTab()),
        pass: () => import('./pass-ui/src/api').then((one) => one.loadPassTab()),
        terminal: () => import('./terminal/src/api').then((one) => one.loadTerminalTab()),
        explorer: () => import('./explorer/src/api').then((one) => one.loadExplorerTab()),
        web: loadWebTab,
      }
    : {}),
})
registerSurfaces({
  ...(__ORDEN_APP__ === 'orden'
    ? {
        tasks: () => import('./tasks-views/src/api').then((api) => ({ default: api.TodosPanel })),
        todos: () => import('./tasks-views/src/api').then((api) => ({ default: api.TodosBoard })),
        'chat-links': () => import('./chats-client/src/api').then((one) => one.loadChatLinks()),
        chats: () => import('./chats-client/src/api').then((one) => one.loadChatsPanel()),
        'time-panel': () => import('./time/src/api').then((one) => one.loadTimePanel()),
        'pass-fill': () => import('./pass-ui/src/api').then((one) => one.loadPassFill()),
        'host-picker': () => import('./terminal/src/api').then((one) => one.loadHostPicker()),
        'terminal-mark': () => import('./terminal/src/api').then((one) => one.loadTerminalMark()),
        'private-mark': loadPrivateMark,
        'quick-add': () => import('./quick-add/src/api').then((one) => one.loadQuickAddSheet()),
      }
    : {}),
  'import-mark': () => import('./import/src/api').then((one) => one.loadImportMark()),
  'pages-navigator': () => import('./pages/src/api').then((one) => one.loadNavigator()),
  ...(__AI__
    ? {
        'takeover-bar': () => import('./agents/src/api').then((one) => one.loadTakeoverBar()),
        'agent-rows': () => import('./agents/src/api').then((one) => one.loadAgentRows()),
        'agent-session': () => import('./agents/src/api').then((one) => one.loadAgentSession()),
        spark: () => import('./agents/src/api').then((one) => ({ default: one.Spark })),
        rewrite: loadRewriteSheet,
        ask: () => import('./ai-sidebar/src/api').then((one) => one.loadChatPanel()),
        'quick-question': () => import('./ai-sidebar/src/api').then((one) => one.loadQuickQuestion()),
        'keys-moved': () => import('./ai-providers/src/api').then((one) => one.loadKeysMoved()),
      }
    : {}),
  'phone-tabs': () => import('./phone/src/api').then((one) => one.loadPhoneTabs()),
  'phone-you': () => import('./phone/src/api').then((one) => one.loadPhoneYou()),
  archive: () => archiving().then((one) => one.loadArchive()),
  'note-head': () => import('./note-head/src/api').then((one) => one.loadNoteHead()),
  'note-head-rows': () => import('./note-head/src/api').then((one) => one.noteHeadRows()),
  export: () => import('./export/src/api').then((one) => one.loadExportSheet()),
  'scratchpad-card': () => import('./scratchpad/src/api').then((one) => one.loadScratchpadCard()),
  'crash-ask': () => import('./crash-reports/src/api').then((one) => one.loadCrashAsk()),
  'undo-toast': () => import('./workspace/src/api').then((one) => one.loadUndoToast()),
})
if (__ORDEN_APP__ === 'orden')
  registerSidebarPart({
    id: 'time',
    menu: async () => (await import('./time/src/api')).trackingMenu(),
    toTab: async () => void (await import('./time/src/api')).openTime(),
  })
if (__AI__) {
  registerFeature(() => import('./agents/src/api'))
  registerFeature(() => import('./mcp-servers/src/api'))
  if (isDesktop) registerFeature(() => import('./opencode-client/src/api'))
}
if (__ORDEN_APP__ === 'orden') registerFeature(() => import('./chats-client/src/api'))
registerFeature(() => import('./crash-reports/src/api'))
if (__ORDEN_APP__ === 'orden') registerFeature(() => import('./terminal/src/api'))
registerFeature(() => import('./auto-tidy/src/api'))
if (__ORDEN_APP__ === 'orden')
  registerTabKind('terminal', async () => (await import('./terminal/src/api')).terminalTabKind())
if (__ORDEN_APP__ === 'orden')
  registerCommand(
    'app.new-private',
    async () => (await (await import('./web-tab/src/api')).privateWindows()).openPrivate,
  )
if (__AI__) {
  registerCommand(
    'app.ask-selection',
    async () => (await (await import('./ai-chat/src/api')).chatQuoting()).quoteSelection,
  )
  registerCommand('agents.stop', async () => (await (await import('./agents/src/api')).agentsUi()).stopAgents)
}
if (__ORDEN_APP__ === 'orden') {
  registerCommand('app.explorer', async () => (await import('./explorer/src/api')).openExplorer)
  registerCommand('explorer.turn', async () => (await import('./explorer/src/api')).turnExplorer)
}
registerCommand('app.handwriting', async () => {
  const { handwrite } = await (await import('./canvas/src/api')).handwriting()
  return () => void handwrite()
})
if (__ORDEN_APP__ === 'orden') {
  providePort('explorer.show', {
    offered: () => hiddenKinds.offers('explorer'),
    show: async (path) => (await import('./explorer/src/api')).showInExplorer(path),
  })
  providePort('explorer.carry', {
    carry: async (paths, into, how) => (await import('./explorer/src/api')).carry(null, paths, into, how),
  })
}
if (__ORDEN_APP__ === 'orden')
  providePort('web.sites', {
    dropped: async (folder, list, html) => {
      const [{ siteDropped }, { workspace }] = await Promise.all([siteDropping(), import('./workspace/src/api')])
      return siteDropped(workspace, folder, list, html)
    },
    showData: async (path) => (await webDataSheet()).showWebData(path),
  })
providePort('archive', {
  archive: async (paths) => (await archiving()).archive(paths),
  unarchive: async (path) => (await archiving()).unarchive(path),
  show: async (path) => (await archiving()).showArchive(path),
})
providePort('web.siteIcons', {
  held: async () => (await (await import('./icons/src/api')).siteIconSet()).siteIcons,
})
if (__ORDEN_APP__ === 'orden') {
  registerCommands('pass.', async () => (await import('./pass-sync/src/api')).passCommands)
  registerCommands('terminal.', async () => (await import('./terminal/src/api')).terminalCommands)
}
if (__AI__) {
  registerCommand('ai.threads', async () => {
    const { chat } = await (await import('./ai-chat/src/api')).chatStore()
    return () => chat.showThreads()
  })
}
registerCommandRows('export', async () => (await import('./export/src/api')).exportCommands)
registerCommandRows('export-picker', async () => (await import('./export/src/api')).exportPicker)
if (__AI__) registerCommandRows('agent-undo', async () => (await import('./agent-docs/src/api')).undoRows)
if (__ORDEN_APP__ === 'orden') {
  registerCommandRows('send', async () => (await import('./chats-client/src/api')).sendRows)
  registerCommands('time.', async () => (await import('./time/src/api')).timeCommands)
}
if (__ORDEN_APP__ === 'orden')
  registerHearing(async () => (await (await import('./web-tab/src/api')).pagesHanded()).hearPages)
registerHearing(async () => (await (await import('./pdf/src/api')).handed()).hearPdfs)
if (__ORDEN_APP__ === 'orden') registerTabKind('chat', async () => (await import('./chats-client/src/api')).chatTabKind)
if (__AI__) {
  registerAgentVerbs(async () => (await import('./agent-host/src/api')).hostVerbs)
  registerAgentVerbs(async () => (await import('./explorer/src/api')).explorerVerbs())
  registerAgentVerbs(async () => (await import('./chats-client/src/api')).chatVerbs())
  registerAgentVerbs(async () => (await (await import('./terminal/src/api')).terminalAgent()).terminalVerbs)
  registerAgentVerbs(async () => await (await import('./time/src/api')).timeAgentVerbs())
  registerAgentTabKind(
    'terminal',
    async () => (await (await import('./terminal/src/api')).terminalAgent()).terminalTabs,
  )
  registerAgentTabKind('online', async () => (await (await import('./terminal/src/api')).terminalAgent()).onlineTabs)
}
registerSettingsPart({
  section: 'import',
  card: true,
  shown: () => true,
  load: async () => {
    const { loadMigrateRows } = await import('./import/src/api')
    return partView((await loadMigrateRows()).default, () => ({}))
  },
})
export async function warmDoors(): Promise<void> {
  await startup.turn('doors')
  await knock([
    () => findBar(),
    () => searchPanel(),
    () => linksPanel(),
    () => import('./native-menu/src/api').then((one) => one.appMenuRows()),
    () => readingSurface(),
    () => surfacesWarm().then((one) => one.warmSurfaces()),
    () => loadFind(),
    () => loadLineCommands(),
    () =>
      Promise.all([import('./commands/src/api'), commandRowsLoaded()]).then(([{ blockRows }]) => setBlocks(blockRows)),
    () => spacePickerDialog.ask(true),
    () => spacesMenu(),
    () => paletteDoor.ask(true),
    () => promptSheet.ask(true),
    () => contextMenu.ask(true),
    () => formatBar.ask(),
    () => signInSheet.ask(true),
    () => joinSheet.ask(true),
    () => undoToastNotice.ask(),
    () => import('./context-menu/src/api').then((one) => one.loadFieldMenu()),
    __AI__ ? () => import('./ai-providers/src/api') : undefined,
    () => import('./tab-strip/src/api').then((one) => one.tabMenus()),
    () => import('./tab-strip/src/api').then((one) => one.stripMenus()),
    () => import('./row-menu/src/api').then((one) => one.rowMenus()),
    () => import('./editor-menu/src/api'),
    () => import('./tab-cycle/src/api'),
    () => import('./tab-strip/src/api').then((one) => one.tabNumbers()),
    () => import('./tab-strip/src/api').then((one) => one.tabCarrying()),
    () => paneMoves().then((one) => one.followPointer()),
    () => fillBar(),
    previewCards,
    noteCovers,
    () => warmCalls(),
    () =>
      Promise.all([import('./first-screen/src/api'), import('./workspace/src/api')]).then(([one, { workspace }]) =>
        one.keepFirstScreens(workspace),
      ),
    () => reloadWhen(),
    () => import('./icon-picker/src/api').then((one) => one.loadWebIcons()).then((one) => one.watchWebIcons()),
    () => import('./ui-controls/src/api').then((one) => one.watchKeyboard()),
    () => import('./back-swipe/src/api').then((one) => one.listenSwipes()),
  ])
}
async function knock(doors: readonly ((() => unknown) | undefined)[]): Promise<void> {
  const asked: Promise<unknown>[] = []
  for (const open of doors) {
    if (!open) continue
    const one = Promise.resolve().then(open)
    one.catch(() => undefined)
    asked.push(one)
    await breathe()
  }
  await Promise.all(asked)
}
