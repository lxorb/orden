import { tick } from 'svelte'
import { askSheet, unawaited, webPages } from '@orden/contracts'
import { focusEditor } from './focus'
import {
  IN_A_PAGE,
  identifier,
  log,
  without,
  forget,
  isRecord,
  ownerOf,
  stored,
  isDesktop,
} from '../../platform/src/api'
import { hasWords, isDraft, type Tab } from '../../documents/src/api'
import { archivedRefused, workspace } from './workspace.svelte'
import { type Frame, pane, paneIn, paneInUse } from '../../panes/src/api'
import { GLOBAL, readSets, type SetDraft, type SetsDraft, setKey, sharedGoesTo, tidied } from './sets'
import { TABS_KEY, tabSets } from './spaces'
import { TAB_KINDS } from '../../tab-kinds/src/api'

interface Aside {
  frame: Frame
  focused: string
  fills: string | null
  preview: string | null
  held: string | null
  inPage: boolean
}
const asideWith = (frame: Frame, focused: string): Aside => ({
  frame,
  focused: paneInUse(frame, focused).id,
  fills: null,
  preview: null,
  held: null,
  inPage: false,
})
const hiddenTabs = () => import('./hidden-tabs.svelte').then((one) => one.hiddenTabs)
function inPage(): boolean {
  const root = typeof document === 'undefined' ? null : (document.documentElement as Element | null)
  return root?.hasAttribute(IN_A_PAGE) ?? false
}
class Sets {
  private aside = $state.raw<Record<string, Aside>>({})
  private drafted: Record<string, SetDraft> = {}
  private building = new Map<string, Promise<void>>()
  on: string
  private going: Promise<void> = Promise.resolve()
  constructor() {
    const read = readSets(workspace.setsRead)
    const on = read?.on ?? GLOBAL
    this.on = on === GLOBAL ? setKey(workspace.activeSpaceId) : on
    this.drafted = read?.aside ?? {}
    this.handOver()
    workspace.setsWritten = () => this.written()
    workspace.setOf = (tab) => this.setOf(tab)
    tabSets.fetched = true
    void askSheet('space-sound')
  }
  private handOver() {
    const shared = this.drafted[GLOBAL]
    const kept = stored(TABS_KEY)
    forget(TABS_KEY)
    if (!shared || workspace.activeSpaceId === null) return
    const owned = new Set(isRecord(kept) ? Object.keys(kept).filter((one) => kept[one] === 'space') : [])
    const to = sharedGoesTo(
      workspace.spaces.map((one) => one.id),
      owned,
      (space) => space === this.on || space in this.drafted,
    )
    if (to === null) return
    this.drafted = { ...without(this.drafted, GLOBAL), [to]: shared }
  }
  async wake(): Promise<void> {
    for (const key of Object.keys(this.drafted)) {
      await this.built(key).catch((error: unknown) => {
        log('warn', `sets: ${key} was not built - ${String(error)}`)
      })
    }
    if (this.on !== GLOBAL && this.aside[GLOBAL]) {
      this.carry(this.tabsOf(GLOBAL), workspace.panes.focusedId)
      this.aside = without(this.aside, GLOBAL)
    }
  }
  async toSpace(id: string): Promise<void> {
    const ws = workspace
    this.going = this.going.catch(() => undefined).then(() => this.swap(id))
    await this.going
    ws.clearSelection()
    await ws.loadTree()
  }
  private async swap(id: string): Promise<void> {
    const ws = workspace
    const to = setKey(id)
    if (to === this.on) {
      ws.activeSpaceId = id
      return
    }
    await this.built(to)
    if (this.on === GLOBAL && !this.aside[to]) {
      this.on = to
      ws.activeSpaceId = id
      return
    }
    const left = this.on
    const coming = this.aside[to]
    this.putAside(left)
    this.bringIn(to, coming)
    ws.activeSpaceId = id
    unawaited(this.settle(left, to, coming))
  }
  private putAside(key: string) {
    const ws = workspace
    this.aside = {
      ...this.aside,
      [key]: {
        frame: ws.panes.frame,
        focused: ws.panes.focusedId,
        fills: ws.panes.fills,
        preview: ws.previewTabId,
        held: ws.heldTabId,
        inPage: inPage(),
      },
    }
  }
  private bringIn(key: string, set: Aside | undefined) {
    const ws = workspace
    this.aside = without(this.aside, key)
    this.on = key
    const frame = set ? this.tidy(set.frame) : pane(identifier())
    ws.panes.swapping = true
    ws.panes.restore(frame, set?.focused ?? frame.id)
    ws.panes.fills = set?.fills && paneIn(frame, set.fills) ? set.fills : null
    ws.previewTabId = set?.preview ?? null
    ws.heldTabId = set?.held ?? null
  }
  private async settle(left: string, to: string, coming: Aside | undefined) {
    setTimeout(() => (workspace.panes.swapping = false))
    await tick()
    const front = workspace.active?.kind
    if (coming && typeof document !== 'undefined' && (front === 'note' || (front === 'web' && coming.inPage))) {
      focusEditor()
    }
    if (!isDesktop) return
    const hidden = await hiddenTabs()
    hidden.came(this.tabsOf(to))
    await hidden.left(this.tabsOf(left))
  }
  tabsOf(key: string): Tab[] {
    const frame = this.frameOf(key)
    return frame ? workspace.tabs.filter((tab) => paneIn(frame, tab.paneId)) : []
  }
  frameOf(key: string): Frame | null {
    if (key === this.on) return workspace.panes.frame
    return this.aside[key]?.frame ?? null
  }
  private setOf(tab: Tab): string | null {
    return Object.entries(this.aside).find(([, set]) => paneIn(set.frame, tab.paneId))?.[0] ?? null
  }
  private tidy(frame: Frame): Frame {
    return tidied(
      frame,
      (paneId) => workspace.heldIn(paneId).map((tab) => tab.id),
      (strip) => workspace.panes.successorOf(strip),
    )
  }
  async reveal(id: string): Promise<void> {
    const ws = workspace
    const tab = ws.tabs.find((one) => one.id === id)
    if (!tab) return
    if (ws.archivedTab(tab)) {
      archivedRefused()
      return
    }
    const key = this.setOf(tab)
    if (key !== null && ws.spaces.some((one) => one.id === key)) await this.toSpace(key)
    if (!ws.panes.at(tab.paneId)) this.carry([tab], ws.panes.focusedId)
    ws.activeTabId = id
  }
  private carry(tabs: readonly Tab[], paneId: string) {
    const ws = workspace
    for (const tab of tabs) tab.paneId = paneId
    ws.tabs = [...ws.tabs.filter((tab) => !tabs.includes(tab)), ...tabs]
  }
  async fileAway(tabs: readonly Tab[]): Promise<void> {
    const here = workspace.activeSpaceId
    const homes = new Map(tabs.map((tab) => [tab, ownerOf(tab.path, tab.note.home, workspace.spaces)]))
    for (const space of new Set(homes.values())) {
      if (space === null || space === here) continue
      const going = tabs.filter((tab) => homes.get(tab) === space)
      await this.adopt(going, space)
    }
  }
  async adopt(tabs: readonly Tab[], space: string): Promise<void> {
    const ws = workspace
    const key = setKey(space)
    await this.built(key)
    const there = this.tabsOf(key).filter((tab) => TAB_KINDS[tab.kind].single)
    const coming = tabs.filter((tab) => this.keyOf(tab) !== key)
    const twice = coming.filter((tab) => there.some((one) => one.kind === tab.kind))
    const second = twice.map((tab) => tab.id)
    if (second.length) ws.closeEach(second, false)
    const moving = coming.filter((tab) => !twice.includes(tab))
    if (!moving.length) return
    const shown = moving.filter((tab) => ws.panes.at(tab.paneId))
    const left = new Set(moving.map((tab) => this.keyOf(tab)))
    if (moving.some((tab) => tab.id === ws.previewTabId)) ws.previewTabId = null
    if (moving.some((tab) => tab.id === ws.heldTabId)) ws.heldTabId = null
    const set = this.aside[key]
    if (key === this.on) {
      this.carry(moving, ws.panes.focusedId)
    } else if (set) {
      const into = paneInUse(set.frame, set.focused)
      this.carry(moving, into.id)
      workspace.panes.arrived(moving.map((tab) => tab.id))
      into.activeTabId = moving.at(-1)?.id ?? into.activeTabId
    } else {
      this.aside = { ...this.aside, [key]: this.fresh(moving) }
    }
    for (const one of left) {
      if (one === this.on) this.retidyOn()
      else if (one !== null) this.retidy(one)
    }
    if (!isDesktop || !shown.length) return
    const hidden = await hiddenTabs()
    await hidden.left(shown.filter((tab) => !ws.panes.at(tab.paneId)))
  }
  private keyOf(tab: Tab): string | null {
    return workspace.panes.at(tab.paneId) ? this.on : this.setOf(tab)
  }
  private retidyOn() {
    const ws = workspace
    const frame = this.tidy(ws.panes.frame)
    ws.panes.restore(frame, ws.panes.focusedId)
    if (ws.panes.fills !== null && !paneIn(frame, ws.panes.fills)) ws.panes.fills = null
  }
  private fresh(tabs: readonly Tab[]): Aside {
    const made = pane(identifier())
    this.carry(tabs, made.id)
    made.activeTabId = workspace.panes.successorOf(tabs.map((tab) => tab.id))
    return asideWith(made, made.id)
  }
  private retidy(key: string) {
    const set = this.aside[key]
    if (!set) return
    const frame = this.tidy(set.frame)
    this.aside = { ...this.aside, [key]: { ...set, frame, focused: paneInUse(frame, set.focused).id } }
  }
  private built(key: string): Promise<void> {
    const under = this.building.get(key)
    if (under) return under
    const draft = this.drafted[key]
    if (!draft || key === this.on) return Promise.resolve()
    const building = workspace.opened
      .arranging(async () => {
        const { frame, made } = await workspace.built(draft.layout)
        if (key === this.on) return
        this.drafted = without(this.drafted, key)
        if (!made.length) return
        workspace.tabs = [...workspace.tabs, ...made]
        this.aside = { ...this.aside, [key]: asideWith(frame, draft.layout.focused) }
      })
      .finally(() => this.building.delete(key))
    this.building.set(key, building)
    return building
  }
  private written(): SetsDraft | undefined {
    const aside: Record<string, SetDraft> = { ...this.drafted }
    for (const [key, set] of Object.entries(this.aside)) {
      if (!this.tabsOf(key).length) continue
      aside[key] = { layout: workspace.layout(set.frame, set.focused), right: workspace.rightPanel }
    }
    return this.on === GLOBAL && !Object.keys(aside).length ? undefined : { on: this.on, aside }
  }
  readonly playing = $derived.by(() =>
    Object.keys(this.aside).filter(
      (key) => key !== GLOBAL && this.tabsOf(key).some((tab) => tab.kind === 'web' && webPages().of(tab.id).playing),
    ),
  )
  async gone(space: string, ended?: () => void): Promise<void> {
    await this.built(space).catch(() => undefined)
    this.drafted = without(this.drafted, space)
    workspace.scheduleSession()
    if (space === this.on) this.on = GLOBAL
    else {
      this.carry(
        this.tabsOf(space).filter((tab) => isDraft(tab.note) && hasWords(tab.note)),
        workspace.panes.focusedId,
      )
      workspace.closeEach(this.tabsOf(space).map((tab) => tab.id))
      this.aside = without(this.aside, space)
    }
    ended?.()
  }
}
export const sets = new Sets()
void sets.wake()
