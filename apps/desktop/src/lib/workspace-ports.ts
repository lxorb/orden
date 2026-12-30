import { onceLoaded, providePort, type TimeSpaceSeen, whenPortProvided, pressLoaded } from '@orden/contracts'
import { writeBytes } from './file-writes/src/api'
import { gate } from './onboarding/src/api'
import { pdfTabs } from './pages/src/api'
import { samePath } from './platform/src/api'
import { askPlace } from './save-place/src/api'
import { mayCarryBetween } from './sharing/src/api'
import { isScratchpad, pad, shown } from './scratchpad/src/api'
import { searchWarmth } from './search/src/api'
import { spaceArchiving } from './spaces/src/api'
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

const archiving = onceLoaded(() => import('./archive/src/api'))
providePort('files.bytes', { write: (path, bytes) => writeBytes(path, bytes, 'picked') })
serveWorkspace({
  scratchpad: {
    get on() {
      return shown.on
    },
    holds: isScratchpad,
    open: async () => (await pad()).show(),
    show: (take, keep) => shown.show(take, keep),
    hide: (keep) => shown.hide(keep),
  },
  askPlace,
  beginSetup: () => gate.awaitAccount(),
  warmSearch: async (root) => (await searchWarmth()).forSpace(root),
  showArchive: (path) => void pressLoaded(archiving).then((one) => one.showArchive(path)),
  archiveAgain: async (action) => (await archiving()).archiveAgain(action),
  rowsCopied: async () => (await import('./views/src/api')).rowsCopied(),
  mayCarryBetween,
  papers: async () => (await import('./pdf/src/api')).papers(),
  readPapers: async (root, files) => (await import('./pdf/src/api')).readPapers(root, files),
  sheets: () => import('./pdf/src/api'),
  pdfPages: pdfTabs,
})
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
if (__ORDEN_APP__ === 'orden') {
  serveWorkspace({
    sites: {
      openElsewhere: async (path, show) => (await oneWindow()).openElsewhere(path, show),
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
    undoOutside: async (steps) => (await import('./explorer/src/api')).undoOutside(steps),
    redoOutside: async (steps) => (await import('./explorer/src/api')).redoOutside(steps),
    explorerStep: async (tab, by) => {
      const view = (await import('./explorer/src/api')).viewOf(tab)
      await (by < 0 ? view.back() : view.forward())
    },
    mayEnd: async (closing, every) => (await import('./terminal/src/api')).mayEnd(closing, every),
    terminalMoved: async (doc, from, to) => {
      const { moveHistory, readSpec } = await import('./terminal/src/api')
      const key = readSpec(doc)?.key ?? ''
      moveHistory({ space: from, key }, { space: to, key })
    },
    chatsCarried: async (path, folder) => (await import('./chats-client/src/api')).chatsCarried(path, folder),
  })
  whenPortProvided('workspace.view', (view) =>
    view.follow((op) => {
      if (op.op === 'created' || (op.op === 'removed' && (op.heard || op.kind === 'space'))) return
      const change = op.op === 'moved' ? { from: op.from, to: op.to } : { from: op.path, to: null }
      return import('./explorer/src/api').then(({ went }) => went([change]))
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
  providePort('time.open', {
    show: (spec) => {
      const open = workspace.singleHere('time')
      if (open) workspace.activate(open.id)
      else workspace.openUnsaved('time', spec, 'Time tracker')
    },
  })
}
providePort('spaces.archived', {
  listed: async () => (await spaceArchiving()).listed(),
  made: async (space) => (await spaceArchiving()).made(space),
})
