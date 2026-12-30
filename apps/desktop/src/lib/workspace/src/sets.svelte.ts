import { askSheet, webPages } from '@orden/contracts'
import { forget, identifier, isDesktop, isRecord, log, ownerOf, stored } from '../../platform/src/api'
import { hasWords, isDraft, type Tab } from '../../documents/src/api'
import { pane, paneInUse } from '../../panes/src/api'
import { TAB_KINDS } from '../../tab-kinds/src/api'
import { sharedGoesTo } from './sets'
import { GLOBAL } from './spaces.svelte'
import { workspace } from './workspace.svelte'

const TABS_KEY = 'orden:space-tabs'
const desks = workspace.sets
const hiddenTabs = () => import('./hidden-tabs.svelte').then((one) => one.hiddenTabs)
function handOver() {
  const { [GLOBAL]: shared, ...rest } = desks.drafted
  const kept = stored(TABS_KEY)
  forget(TABS_KEY)
  if (!shared || workspace.activeSpaceId === null) return
  const owned = new Set(isRecord(kept) ? Object.keys(kept).filter((one) => kept[one] === 'space') : [])
  const to = sharedGoesTo(
    workspace.spaces.map((one) => one.id),
    owned,
    (space) => space === desks.on || space in rest,
  )
  if (to !== null) desks.drafted = { ...rest, [to]: shared }
}
class Sets {
  constructor() {
    handOver()
    void askSheet('space-sound')
  }
  async wake(): Promise<void> {
    for (const key of Object.keys(desks.drafted)) await this.landed(key)
    if (desks.on === GLOBAL || !desks.aways.includes(GLOBAL)) return
    desks.carry(desks.tabsOf(GLOBAL), workspace.panes.focusedId)
    desks.forget(GLOBAL)
  }
  private landed(key: string): Promise<void> {
    return desks.land(key).catch((error: unknown) => {
      log('warn', `sets: ${key} was not built - ${String(error)}`)
    })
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
  async adopt(tabs: readonly Tab[], key: string, paneId?: string): Promise<void> {
    const ws = workspace
    await desks.land(key)
    const there = desks.tabsOf(key).filter((tab) => TAB_KINDS[tab.kind].single)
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
    const desk = desks.deskOf(key)
    if (key === desks.on) {
      desks.carry(moving, paneInUse(ws.panes.frame, paneId ?? ws.panes.focusedId).id)
    } else if (desk) {
      const into = paneInUse(desk.frame, paneId ?? desk.focusedId)
      desks.carry(moving, into.id)
      ws.panes.arrived(moving.map((tab) => tab.id))
      into.activeTabId = moving.at(-1)?.id ?? into.activeTabId
    } else {
      const made = pane(identifier())
      desks.carry(moving, made.id)
      made.activeTabId = ws.panes.successorOf(moving.map((tab) => tab.id))
      desks.putBy(key, { frame: made, focusedId: made.id })
    }
    for (const one of left) {
      const was = one === null ? undefined : desks.deskOf(one)
      if (one === null || !was) continue
      const { frame, focusedId } = desks.tidy(was)
      if (one === desks.on) ws.panes.restore(frame, focusedId)
      else desks.putBy(one, { ...was, frame, focusedId })
    }
    if (!isDesktop || !shown.length) return
    await (await hiddenTabs()).left(shown.filter((tab) => !ws.panes.at(tab.paneId)))
  }
  private keyOf(tab: Tab): string | null {
    return workspace.panes.at(tab.paneId) ? desks.on : desks.setOf(tab)
  }
  readonly playing = $derived.by(() =>
    desks.aways.filter(
      (key) => key !== GLOBAL && desks.tabsOf(key).some((tab) => tab.kind === 'web' && webPages().of(tab.id).playing),
    ),
  )
  async gone(space: string, ended?: () => void): Promise<void> {
    await desks.land(space).catch(() => undefined)
    if (space !== desks.on) {
      desks.carry(
        desks.tabsOf(space).filter((tab) => isDraft(tab.note) && hasWords(tab.note)),
        workspace.panes.focusedId,
      )
      workspace.closeEach(desks.tabsOf(space).map((tab) => tab.id))
      desks.forget(space)
    }
    workspace.scheduleSession()
    ended?.()
  }
}
export const sets = new Sets()
void sets.wake()
