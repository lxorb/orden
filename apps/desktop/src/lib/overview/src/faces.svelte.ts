import { untrack } from 'svelte'
import { webPages, untilLoaded } from '@orden/contracts'
import type { Tab } from '../../documents/src/api'
import { workspace } from '../../workspace/src/api'
import { TAB_KINDS } from '../../tab-kinds/src/api'
import { evicted, type Face, forgetFaces, LARGEST, readFaces, upgradeFaces, writeFace } from './faces'
import { shownBox, snapshotOf } from './mirror'
import { places, upgradeWindows } from './places.svelte'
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
const tabAt = (id: string | null) => workspace.tabs.find((one) => one.id === id)
const howOf = (tab: Tab) => TAB_KINDS[tab.kind].preview
function warmable(tab: Tab, fronts: ReadonlySet<string>): boolean {
  const how = howOf(tab)
  if (how === 'scrollback') return true
  return tab.drawn !== '' && (how === 'reading' || (how === 'picture' && !fronts.has(tab.id)))
}
function warmSoon(tabs: readonly Tab[], open: readonly Tab[]) {
  clearTimeout(warmTimer)
  const go = () => {
    if (overviewOpen()) return
    void faces.read()
    warming = warming.then(() => import('./warm').then((one) => one.warmed(tabs, open))).catch(() => undefined)
  }
  warmTimer = setTimeout(() => idly(go), WARM_QUIET)
}
function altUp(event: KeyboardEvent) {
  if (event.key !== 'Alt' || overviewOpen()) return
  void untilLoaded(() => import('./warm')).then((one) => one.screensWarmed(workspace.tabs))
}
class Faces {
  private byId = $state.raw<Record<string, Face>>({})
  private written = new Map<string, string>()
  private reading: Promise<void> | null = null
  private restored: ReadonlyMap<string, string> | null = null
  of(id: string): Face | null {
    return this.byId[id] ?? null
  }
  read(): Promise<void> {
    this.reading ??= readFaces().then((kept) => {
      const idOf = new Map([...(this.restored ?? lastingKeys(workspace.tabs))].map(([id, name]) => [name, id]))
      const going = new Set([...evicted(kept), ...kept.filter(([, face]) => broken(face)).map(([name]) => name)])
      const next = { ...this.byId }
      for (const [name, face] of kept) {
        const id = idOf.get(name)
        if (!id || going.has(name) || next[id]) continue
        next[id] = face
        this.written.set(id, name)
      }
      this.byId = next
      this.write([...going, ...kept.map(([name]) => name).filter((name) => idOf.has(name))])
    })
    return this.reading
  }
  take(paneId: string, tab: Tab, box?: DOMRect) {
    if (tab.inPrivate || howOf(tab) !== 'drawn') return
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
      if (howOf(tab) !== 'drawn' || overviewOpen() || document.hidden) return
      if (workspace.panes.at(paneId)?.activeTabId !== tab.id) return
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
    const [w, h] = box && box.width > 0 && box.height > 0 ? [box.width, box.height] : [1280, 800]
    this.keep(tab, { html: null, shot, w, h, at: Date.now() })
  }
  private keep(tab: Tab, face: Face) {
    this.byId = { ...this.byId, [tab.id]: face }
    this.write([], tab.id)
  }
  private write(going: readonly string[] = [], drawn?: string) {
    const names = lastingKeys(workspace.tabs)
    const held = Object.entries(this.byId).filter(([id]) => names.has(id))
    if (held.length < Object.keys(this.byId).length) this.byId = Object.fromEntries(held)
    const before = this.written
    this.written = new Map()
    for (const [id, face] of held) {
      const name = names.get(id) ?? ''
      this.written.set(id, name)
      if (id === drawn || before.get(id) !== name) void writeFace(name, face)
    }
    const still = new Set(this.written.values())
    void forgetFaces([...going, ...before.values()].filter((name) => !still.has(name)))
  }
  opened(open: readonly Tab[]) {
    if (this.restored) places.keepWindows({}, open)
    else {
      places.own(workspace.windowSlot)
      places.recall(open)
    }
    this.restored ??= lastingKeys(open)
    if ([...this.restored.keys()].some((id) => !open.some((tab) => tab.id === id))) void this.read()
    this.write()
  }
}
export const faces = new Faces()
void upgradeFaces()
if (typeof addEventListener === 'function') addEventListener('keyup', altUp, { capture: true, passive: true })
upgradeWindows()
$effect.root(() => {
  let fronts = new Map<string, string | null>()
  $effect.pre(() => {
    const now = new Map(workspace.panes.all.map((pane) => [pane.id, pane.activeTabId]))
    untrack(() => {
      for (const [paneId, id] of fronts) {
        const tab = now.get(paneId) === id ? undefined : tabAt(id)
        if (tab) faces.take(paneId, tab)
      }
      for (const [paneId, id] of now) {
        const tab = fronts.get(paneId) === id ? undefined : tabAt(id)
        if (tab) setTimeout(() => faces.freshen(paneId, tab), ARRIVED)
      }
      fronts = now
    })
  })
  $effect(() => {
    const fresh = setInterval(() => {
      for (const pane of workspace.panes.all) {
        const tab = tabAt(pane.activeTabId)
        if (tab) faces.freshen(pane.id, tab, KEEP_FRESH)
      }
    }, KEEP_FRESH)
    return () => clearInterval(fresh)
  })
  $effect(() => {
    for (const tab of workspace.tabs) {
      const shot = tab.kind === 'web' ? webPages().of(tab.id).shot : null
      if (shot) untrack(() => faces.photographed(tab, shot))
    }
  })
  $effect(() => {
    if (!workspace.restored) return
    const open = [...workspace.tabs]
    const fronts = new Set(workspace.panes.all.map((pane) => pane.activeTabId ?? ''))
    const tabs = open.filter((tab) => warmable(tab, fronts))
    untrack(() => warmSoon(tabs, open))
  })
  $effect(() => {
    const open = [...workspace.tabs]
    if (workspace.restored) untrack(() => faces.opened(open))
  })
})
