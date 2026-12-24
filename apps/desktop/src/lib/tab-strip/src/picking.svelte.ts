import './chosen.css'
import { untrack } from 'svelte'
import type { Tab } from '../../documents/src/api'
import { workspace } from '../../workspace/src/api'
import type { Landing } from '../../panes/src/api'
import { moveToOtherPane } from './ops'

export type Picking = 'toggle' | 'run' | 'add-run'
export function pickingOf(event: Pick<MouseEvent, 'ctrlKey' | 'metaKey' | 'shiftKey'>, mac: boolean): Picking | null {
  const toggle = mac ? event.metaKey : event.ctrlKey
  if (toggle && event.shiftKey) return 'add-run'
  if (event.shiftKey) return 'run'
  return toggle ? 'toggle' : null
}
class Chosen {
  ids = $state.raw<readonly string[]>([])
  anchor: string | null = null
  of(paneId: string): Tab[] {
    const tabs = workspace.tabsIn(paneId).filter((one) => this.ids.includes(one.id))
    const front = workspace.panes.at(paneId)?.activeTabId
    return tabs.length > 1 && tabs.some((one) => one.id === front) ? tabs : []
  }
  private unwatch: (() => void) | null = null
  hold(ids: readonly string[]) {
    this.ids = ids
    this.unwatch ??= $effect.root(() => {
      $effect(() => {
        const paneId = workspace.tabs.find((one) => this.ids.includes(one.id))?.paneId
        const front = paneId && workspace.panes.at(paneId)?.activeTabId
        if (front && !this.ids.includes(front)) untrack(() => this.clear())
      })
    })
  }
  drop(ids: readonly string[]) {
    this.ids = this.ids.filter((one) => !ids.includes(one))
  }
  clear() {
    this.unwatch?.()
    this.unwatch = null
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
  chosen.hold(ids)
  if (ids.includes(id)) return id
  if (ids.includes(front)) return front
  return ids.at(-1) ?? null
}
export function landBlock(ids: readonly string[], lead: string, paneId: string, before: string | null) {
  placeBlock(ids, paneId, before)
  workspace.activate(lead)
}
export function dropBlock(ids: readonly string[], lead: string, where: Landing) {
  const before = where.kind === 'strip' ? where.before : null
  workspace.dropTab(lead, where)
  const into = workspace.tabs.find((one) => one.id === lead)?.paneId
  if (into) landBlock(ids, lead, into, before)
}
export function placeBlock(ids: readonly string[], paneId: string, before: string | null) {
  let next = before
  for (const id of [...ids].reverse()) {
    workspace.dropTab(id, { kind: 'strip', paneId, before: next })
    next = id
  }
}
export function moveManyToOtherPane(ids: readonly string[]) {
  const [first] = ids
  if (first === undefined) return
  moveToOtherPane(first)
  const paneId = workspace.tabs.find((one) => one.id === first)?.paneId
  if (paneId) placeBlock(ids, paneId, null)
}
