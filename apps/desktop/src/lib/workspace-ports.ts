import { providePort, type TimeSpaceSeen, whenPortProvided } from '@orden/contracts'
import { writeBytes } from './file-writes/src/api'
import { beginSetup } from './onboarding/src/api'
import { pdfTabs } from './pages/src/api'
import { askPlace } from './save-place/src/api'
import { mayCarryBetween } from './sharing/src/api'
import { isScratchpad, pad, shown } from './scratchpad/src/api'
import { searchWarmth } from './search/src/api'
import { spaceArchiving } from './spaces/src/api'
import { rowsCopied } from './views/src/api'
import {
  oneWindow,
  pageAiming,
  pages,
  pageZoom,
  siteMaking,
  webDataStores,
  webNotes,
  websiteConverting,
} from './web-tab/src/api'
import { sync } from './sync-store/src/api'
import { workspace } from './workspace/src/api'
import { serveWorkspace } from './workspace/src/services'
import { openTodoNote } from './todo-notes'

providePort('files.bytes', { write: writeBytes })
serveWorkspace({
  scratchpad: {
    get on() {
      return shown.on
    },
    holds: isScratchpad,
    open: async () => (await pad()).show(),
    show: (take) => shown.show(take),
    hide: () => shown.hide(),
  },
  askPlace,
  beginSetup,
  warmSearch: async (root) => (await searchWarmth()).forSpace(root),
  showArchive: (path) => void import('./archive/src/api').then((one) => one.showArchive(path)),
  archiveAgain: async (action) => (await import('./archive/src/api')).archiveAgain(action),
  rowsCopied,
  mayCarryBetween,
  papers: async () => (await import('./pdf/src/api')).papers(),
  readPapers: async (root, files, tree) => (await import('./pdf/src/api')).readPapers(root, files, tree),
  sheets: () => import('./pdf/src/api'),
  pdfPages: pdfTabs,
})
if (__ORDEN_APP__ === 'orden') {
  serveWorkspace({
    sites: {
      heldElsewhere: async (path) => (await oneWindow()).heldElsewhere(path),
      showElsewhere: async (path) => (await oneWindow()).showElsewhere(path),
      asShortcut: async (ws, path) => (await websiteConverting()).asShortcut(ws, path),
      convertWebsites: async (ws) => (await websiteConverting()).convertWebsites(ws),
      webUrlOf: async (text) => (await webNotes()).webUrlOf(text),
      newSite: async (ws, dir, named) => (await siteMaking()).newSite(ws, dir, named),
      aimed: async (ws, tab, url) => (await pageAiming()).aimed(ws, tab, url),
      zoomStep: async (tab, step) => {
        const { zoomStep } = await pageZoom()
        zoomStep(tab, pages.of(tab), step)
      },
    },
    webData: webDataStores,
    undoOutside: async (action) => (await import('./explorer/src/api')).undoOutside(action),
    redoOutside: async (action) => (await import('./explorer/src/api')).redoOutside(action),
    explorerStep: async (tab, by) => {
      const view = (await import('./explorer/src/api')).viewOf(tab)
      await (by < 0 ? view.back() : view.forward())
    },
    mayEnd: async (closing, every) => (await import('./terminal/src/api')).mayEnd(closing, every),
    terminalClosed: async (tab) => (await import('./terminal/src/api')).endUnseen(tab),
    terminalMoved: async (doc, from, to) => {
      const { moveHistory, readSpec } = await import('./terminal/src/api')
      const key = readSpec(doc)?.key ?? ''
      moveHistory({ space: from, key }, { space: to, key })
    },
    chatsCarried: async (path, folder) => (await import('./chats-client/src/api')).chatsCarried(path, folder),
  })
  whenPortProvided('workspace.view', (view) =>
    view.follow((op) => {
      if (op.op !== 'moved') return
      return import('./explorer/src/api').then(
        ({ moved }) => moved(op.from, op.to),
        () => undefined,
      )
    }),
  )
}
if (__ORDEN_APP__ === 'orden') {
  const seen = (space: { id: string; name: string; root: string }): TimeSpaceSeen => ({
    id: space.id,
    key: sync.remoteIdFor(space.root) ?? `name:${space.name}`,
    name: space.name,
    icon: workspace.iconFor(space.id),
  })
  providePort('time.places', {
    get space() {
      const space = workspace.activeSpace
      return space ? seen(space) : null
    },
    get tab() {
      return workspace.active
    },
    get spaces() {
      return workspace.spaces.map(seen)
    },
    get tabs() {
      return workspace.tabs
    },
  })
  providePort('todos.notes', { open: openTodoNote })
  providePort('time.open', {
    show: (spec) => {
      const open = workspace.singleHere('time')
      if (open) workspace.activate(open.id)
      else workspace.openUnsaved('time', spec, 'Time tracker')
    },
  })
}
providePort('spaces.archived', { listed: async () => (await spaceArchiving()).listed() })
