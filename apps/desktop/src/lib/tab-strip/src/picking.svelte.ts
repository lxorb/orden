import './chosen.css'
import { untrack } from 'svelte'
import type { Tab } from '../../documents/src/api'
import { workspace } from '../../workspace/src/api'
import type { Landing } from '../../panes/src/api'
import { duplicateTab, moveToOtherPane } from './ops'

export type Picking = 'toggle' | 'run' | 'add-run'
export function pickingOf(event: Pick<MouseEvent, 'ctrlKey' | 'metaKey' | 'shiftKey'>, mac: boolean): Picking | null {
  const toggle = mac ? event.metaKey : event.ctrlKey
  if (toggle && event.shiftKey) return 'add-run'
  if (event.shiftKey) return 'run'
  return toggle ? 'toggle' : null
}
class Chosen {
  paneId = $state<string | null>(null)
  ids = $state<readonly string[]>([])
  anchor: string | null = null
  of(paneId: string): Tab[] {
    if (this.paneId !== paneId || this.ids.length < 2) return []
    const front = workspace.panes.at(paneId)?.activeTabId
    if (!front || !this.ids.includes(front)) return []
    const tabs = workspace.tabsIn(paneId).filter((one) => this.ids.includes(one.id))
    return tabs.length > 1 ? tabs : []
  }
  private unwatch: (() => void) | null = null
  hold(paneId: string, ids: readonly string[]) {
    this.paneId = paneId
    this.ids = ids
    this.unwatch ??= $effect.root(() => {
      $effect(() => {
        const pane = this.paneId
        const front = pane === null ? null : workspace.panes.at(pane)?.activeTabId
        if (front && !this.ids.includes(front)) untrack(() => this.clear())
      })
    })
  }
  drop(ids: readonly string[]) {
    const kept = this.ids.filter((one) => !ids.includes(one))
    if (kept.length === this.ids.length) return
    if (kept.length < 2) this.clear()
    else {
      this.ids = kept
      if (this.anchor !== null && ids.includes(this.anchor)) this.anchor = null
    }
  }
  clear() {
    this.unwatch?.()
    this.unwatch = null
    this.paneId = null
    this.ids = []
    this.anchor = null
  }
}
export const chosen = new Chosen()
export function runOf(order: readonly string[], from: string, to: string): string[] {
  const a = order.indexOf(from)
  const b = order.indexOf(to)
  if (a < 0 || b < 0) return order.includes(to) ? [to] : []
  return order.slice(Math.min(a, b), Math.max(a, b) + 1)
}
export function pick(paneId: string, id: string, how: Picking): string | null {
  const order = workspace.tabsIn(paneId).map((one) => one.id)
  const front = workspace.panes.at(paneId)?.activeTabId ?? id
  const had = chosen.of(paneId).map((one) => one.id)
  const now = had.length ? had : [front]
  const anchor = chosen.anchor !== null && now.includes(chosen.anchor) ? chosen.anchor : front
  let ids: string[]
  if (how === 'toggle') {
    ids = now.includes(id) ? now.filter((one) => one !== id) : [...now, id]
    chosen.anchor = id
  } else {
    const run = runOf(order, anchor, id)
    ids = how === 'run' ? run : [...now, ...run.filter((one) => !now.includes(one))]
    chosen.anchor = anchor
  }
  chosen.hold(paneId, ids)
  if (ids.includes(id)) return id
  if (ids.includes(front)) return front
  return ids.at(-1) ?? null
}
export function landBlock(ids: readonly string[], lead: string, paneId: string, before: string | null) {
  placeBlock(ids, paneId, before)
  workspace.activate(lead)
  chosen.paneId = paneId
}
export function dropBlock(ids: readonly string[], lead: string, where: Landing) {
  const before = where.kind === 'strip' ? (workspace.tabsIn(where.paneId)[where.at]?.id ?? null) : null
  workspace.dropTab(lead, where)
  const into = workspace.tabs.find((one) => one.id === lead)?.paneId
  if (into) landBlock(ids, lead, into, before)
}
export function placeBlock(ids: readonly string[], paneId: string, before: string | null) {
  let next = before
  for (const id of [...ids].reverse()) {
    const strip = workspace.tabsIn(paneId).filter((one) => one.id !== id)
    const at = next === null ? -1 : strip.findIndex((one) => one.id === next)
    workspace.moveTab(id, paneId, at < 0 ? strip.length : at)
    next = id
  }
}
export function moveManyToOtherPane(ids: readonly string[]) {
  const [first] = ids
  if (first === undefined) return
  moveToOtherPane(first)
  const paneId = workspace.tabs.find((one) => one.id === first)?.paneId
  if (!paneId) return
  placeBlock(ids, paneId, null)
  chosen.paneId = paneId
}
export function duplicateMany(ids: readonly string[]) {
  for (const id of ids) duplicateTab(id)
}
export async function closeChosen(tabs: readonly Tab[]) {
  await workspace.closeMany(tabs.map((one) => one.id))
}
