import { untrack } from 'svelte'
import { webPages } from '@orden/contracts'
import type { Tab } from '../../documents/src/api'
import { workspace } from '../../workspace/src/api'
import { TAB_KINDS } from '../../tab-kinds/src/api'
import { evicted, type Face, forgetFaces, LARGEST, readFaces, sizeOf, upgradeFaces, writeFace } from './faces'
import { shownBox, snapshotOf } from './mirror'
import { upgradeWindows } from './places.svelte'
import { lastingKeys } from './tab-keys'

const TAKE_LATER = 700
const ARRIVED = 1500
const KEEP_FRESH = 30_000
const shows = (html: string) => /<(?:img|svg|canvas)\b|>[^<]*[^<\s][^<]*</.test(html)
const broken = (face: Face) => face.html !== null && (face.html.includes('class="offstage') || !shows(face.html))
const idly = (work: () => void) =>
  typeof requestIdleCallback === 'function' ? requestIdleCallback(work, { timeout: 4000 }) : setTimeout(work, 0)
const WARM_QUIET = 1500
const overviewOpen = () => document.documentElement.dataset.overview !== undefined
let warming: Promise<unknown> = Promise.resolve()
let warmTimer: ReturnType<typeof setTimeout> | undefined
function warmable(tab: Tab): boolean {
  const how = TAB_KINDS[tab.kind].preview
  return how === 'scrollback' || ((how === 'reading' || how === 'picture') && tab.doc !== '')
}
const inFront = (tab: Tab, fronts: ReadonlySet<string>): boolean =>
  TAB_KINDS[tab.kind].preview === 'picture' && fronts.has(tab.id)
function warmSoon(tabs: readonly Tab[], open: readonly Tab[]) {
  clearTimeout(warmTimer)
  warmTimer = setTimeout(() => {
    const go = () => {
      if (overviewOpen()) return
      void faces.read()
      warming = warming.then(() => import('./warm').then((one) => one.warmed(tabs, open))).catch(() => undefined)
    }
    idly(go)
  }, WARM_QUIET)
}
function altUp(event: KeyboardEvent) {
  if (event.key !== 'Alt' || overviewOpen()) return
  void import('./warm').then((one) => one.screensWarmed(workspace.tabs))
}
class Faces {
  private byId = $state.raw<Record<string, Face>>({})
  private written = new Map<string, string>()
  private reading: Promise<void> | null = null
  of(id: string): Face | null {
    return this.byId[id] ?? null
  }
  read(): Promise<void> {
    this.reading ??= readFaces().then((kept) => {
      const names = lastingKeys(workspace.tabs)
      const idOf = new Map([...names].map(([id, name]) => [name, id]))
      const going = new Set([...evicted(kept), ...kept.filter(([, face]) => broken(face)).map(([name]) => name)])
      const next = { ...this.byId }
      for (const [name, face] of kept) {
        const id = idOf.get(name)
        if (id && !going.has(name) && !next[id]) {
          next[id] = face
          this.written.set(id, name)
        }
      }
      this.byId = next
      void forgetFaces([...going])
    })
    return this.reading
  }
  take(paneId: string, tab: Tab, box?: DOMRect) {
    if (tab.inPrivate || TAB_KINDS[tab.kind].preview !== 'drawn') return
    const later = snapshotOf(paneId, box)
    if (!later) return
    setTimeout(() => {
      if (!workspace.tabs.includes(tab)) return
      const snapshot = later()
      if (snapshot) this.drew(tab, snapshot)
    }, TAKE_LATER)
  }
  freshen(paneId: string, tab: Tab, older = 0) {
    idly(() => {
      if (overviewOpen() || document.hidden || workspace.panes.at(paneId)?.activeTabId !== tab.id) return
      if (Date.now() - (this.byId[tab.id]?.at ?? 0) < older) return
      this.take(paneId, tab, shownBox(paneId) ?? undefined)
    })
  }
  drew(tab: Tab, snapshot: { html: string; w: number; h: number }) {
    if (tab.inPrivate || snapshot.html.length > LARGEST || !shows(snapshot.html) || !workspace.tabs.includes(tab))
      return
    this.keep(tab, { ...snapshot, shot: null, at: Date.now() })
  }
  photographed(tab: Tab, shot: string) {
    if (tab.inPrivate || this.byId[tab.id]?.shot === shot || shot.length > LARGEST) return
    const box = shownBox(tab.paneId)
    const w = box && box.width > 0 ? box.width : 1280
    const h = box && box.height > 0 ? box.height : 800
    this.keep(tab, { html: null, shot, w, h, at: Date.now() })
  }
  private keep(tab: Tab, face: Face) {
    this.byId = { ...this.byId, [tab.id]: face }
    const names = lastingKeys(workspace.tabs)
    const name = names.get(tab.id)
    if (!name || sizeOf(face) <= 0) return
    void writeFace(name, face)
    const before = this.written.get(tab.id)
    this.written.set(tab.id, name)
    if (before && before !== name && ![...names.values()].includes(before)) {
      void forgetFaces([before])
    }
  }
  closed(names: ReadonlyMap<string, string>, open: readonly Tab[]) {
    const now = lastingKeys(open)
    const still = new Set(now.values())
    const gone = [...names, ...this.written].filter(([id]) => !now.has(id))
    if (!gone.length) return
    const leaving = new Set(gone.map(([id]) => id))
    this.byId = Object.fromEntries(Object.entries(this.byId).filter(([id]) => !leaving.has(id)))
    for (const id of leaving) this.written.delete(id)
    void forgetFaces([...new Set(gone.map(([, name]) => name))].filter((name) => !still.has(name)))
  }
}
export const faces = new Faces()
void upgradeFaces()
if (typeof addEventListener === 'function') addEventListener('keyup', altUp, { capture: true, passive: true })
upgradeWindows()
$effect.root(() => {
  let fronts = new Map<string, string>()
  $effect.pre(() => {
    const now = new Map(workspace.panes.all.map((pane) => [pane.id, pane.activeTabId ?? '']))
    untrack(() => {
      for (const [paneId, id] of fronts) {
        if (!id || now.get(paneId) === id) continue
        const tab = workspace.tabs.find((one) => one.id === id)
        if (tab) faces.take(paneId, tab)
      }
      for (const [paneId, id] of now) {
        const tab = id && fronts.get(paneId) !== id ? workspace.tabs.find((one) => one.id === id) : undefined
        if (tab) setTimeout(() => faces.freshen(paneId, tab), ARRIVED)
      }
      fronts = now
    })
  })
  $effect(() => {
    const fresh = setInterval(() => {
      for (const pane of workspace.panes.all) {
        const tab = workspace.tabs.find((one) => one.id === pane.activeTabId)
        if (tab && TAB_KINDS[tab.kind].preview === 'drawn') faces.freshen(pane.id, tab, KEEP_FRESH)
      }
    }, KEEP_FRESH)
    return () => clearInterval(fresh)
  })
  $effect(() => {
    for (const tab of workspace.tabs) {
      if (tab.kind !== 'web') continue
      const shot = webPages().of(tab.id).shot
      if (shot) untrack(() => faces.photographed(tab, shot))
    }
  })
  $effect(() => {
    if (!workspace.restored) return
    const open = [...workspace.tabs]
    const fronts = new Set(workspace.panes.all.map((pane) => pane.activeTabId ?? ''))
    const tabs = open.filter((tab) => !inFront(tab, fronts) && warmable(tab))
    untrack(() => warmSoon(tabs, open))
  })
  let names = new Map<string, string>()
  $effect(() => {
    const open = [...workspace.tabs]
    if (!workspace.restored) return
    untrack(() => {
      faces.closed(names, open)
      names = lastingKeys(open)
    })
  })
})
