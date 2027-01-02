import type { Tab } from '../../documents/src/api'
import { paneAround, type Toward, views, Walk } from '../../panes/src/api'
import { KeptSwitch } from '../../platform/src/api'
import type { Panel } from '../../session/src/api'
import { frontTakes, staysOn } from '../../ui-kit/src/api'
import { agentMarks } from './agent-marks.svelte'
import { pageInFront } from './keyboard'
import { isRegion, type Region, REGIONS, stepRegion } from './regions'
import { workspace } from './workspace.svelte'

const FOCUSABLE = '[tabindex="0"], button, input, select, textarea, a[href], summary, [contenteditable="true"]'
function shownIn(box: Element | null | undefined, selector: string): HTMLElement | null {
  for (const one of box?.querySelectorAll<HTMLElement>(selector) ?? []) {
    const away = one.closest('[inert], [hidden]')
    if (away === null || away === box || !box?.contains(away)) return one
  }
  return null
}
function reachable(node: Element): boolean {
  if (!(node instanceof HTMLElement)) return false
  if (node.matches(':disabled') || node.getAttribute('aria-hidden') === 'true') return false
  if (node.closest('[inert]')) return false
  if (node.tabIndex < 0) return false
  return node.getClientRects().length > 0
}
function standing(box: HTMLElement): boolean {
  if (box.getClientRects().length === 0 || box.closest('[inert]')) return false
  if (box.childElementCount === 0) return false
  return getComputedStyle(box).visibility !== 'hidden'
}
function boxOf(name: Region, inPane = workspace.panes.focusedId): HTMLElement | null {
  for (const found of document.querySelectorAll<HTMLElement>(`[data-region="${name}"]`)) {
    if (!standing(found)) continue
    if (found.dataset.panel !== undefined && found.dataset.panel !== workspace.openOn('left')) continue
    const pane = found.dataset.strip ?? paneAround(found)?.id
    if (pane !== undefined && pane !== inPane) continue
    return found
  }
  return null
}
function regionsOn(): Region[] {
  return REGIONS.filter((name) => boxOf(name) !== null)
}
function regionHere(): Region | null {
  const at = document.activeElement
  const name = at?.closest('[data-region]')?.getAttribute('data-region')
  if (name === undefined) return null
  return isRegion(name) ? name : null
}
function within(name: Region, panel?: Panel, pane?: string): HTMLElement | null {
  const region = boxOf(name, pane)
  return (panel ? region?.querySelector<HTMLElement>(`[data-panel="${panel}"]`) : null) ?? region
}
function entryOf(name: Region, panel?: Panel, pane = workspace.panes.focusedId): HTMLElement | null {
  const region = within(name, panel, pane)
  const box = shownIn(region, '.column.is-active') ?? region
  if (!box) return null
  const writing = shownIn(box, '.cm-content, .xterm textarea, [data-entry]')
  if (writing) return writing
  for (const one of box.querySelectorAll<HTMLElement>(FOCUSABLE)) {
    if (one.closest('[data-note-head]')) continue
    if (reachable(one) && one.getAttribute('role') !== 'separator') return one
  }
  if (box.tabIndex < 0 && !box.hasAttribute('tabindex')) box.tabIndex = -1
  return box
}
let going: { panel: Panel; frame: number } | null = null
function stopGoing(): void {
  if (going) cancelAnimationFrame(going.frame)
  going = null
}
function intoPage(tab: string): void {
  document.querySelector<HTMLElement>(`[data-web-tab="${CSS.escape(tab)}"] > embed`)?.focus({ preventScroll: true })
}
function focusRegion(name: Region, panel?: Panel, pane?: string): boolean {
  stopGoing()
  const entry = entryOf(name, panel, pane)
  if (!entry) return false
  const page = entry.dataset.webTab
  if (page !== undefined) {
    workspace.activate(page)
    intoPage(page)
    return true
  }
  const view = views.of(pane ?? workspace.panes.focusedId)
  if (view?.contentDOM === entry) view.focus()
  else entry.focus({ preventScroll: name === 'editor' })
  if (name !== 'editor') staysOn(within(name, panel) ?? entry)
  return document.activeElement === entry
}
export function focusEditor(): boolean {
  const page = pageInFront()
  if (page === null) return focusRegion('editor')
  stopGoing()
  workspace.activate(page)
  intoPage(page)
  return true
}
export function movePane(toward: Toward): void {
  if (workspace.panes.focusToward(toward)) focusEditor()
}
export const editorTakes = (): void => frontTakes({ focus: () => focusEditor() })
if (typeof document !== 'undefined') workspace.sets.takes = editorTakes
export function focusShown(only?: 'page'): boolean {
  if (going !== null) return true
  const { id, activeTabId } = workspace.panes.keyed
  if (pageInFront(workspace.tabById(activeTabId)) === null) return !only && focusRegion('editor', undefined, id)
  workspace.panes.activate(id, activeTabId)
  if (activeTabId !== null) intoPage(activeTabId)
  return true
}
export function focusList(): boolean {
  return focusRegion('list')
}
export function intoSide(side: 'left' | 'right'): HTMLElement | null {
  if (!focusRegion(side === 'right' ? 'right' : 'space')) return null
  return document.activeElement instanceof HTMLElement ? document.activeElement : null
}
export function stepRegionFocus(direction: number): boolean {
  const present = regionsOn()
  let from: string | null = regionHere()
  let left = present.length
  while (left-- > 0) {
    const next = stepRegion(present, from, direction)
    if (!next) return false
    if (focusRegion(next)) return true
    from = next
  }
  return false
}
export function openAgentSession(agent: string): void {
  agentMarks.open = agent
  revealPanel('ask')
}
export function revealPanel(panel: Panel): void {
  if (!workspace.offers(panel)) return
  const side = workspace.sideOf(panel)
  const region: Region = side === 'right' ? 'right' : 'list'
  if (workspace.openOn(side) === panel && (going?.panel === panel || regionHere() === region)) {
    focusEditor()
    return
  }
  workspace.showPanel(panel)
  settle(region, panel)
}
function settle(name: Region, panel: Panel, left = 8): void {
  stopGoing()
  const frame = requestAnimationFrame(() => {
    going = null
    const at = document.activeElement
    if (at instanceof HTMLElement && at.isConnected && within(name, panel)?.contains(at)) return
    focusRegion(name, panel)
    if (left > 0) settle(name, panel, left - 1)
  })
  going = { panel, frame }
}
function pressRegion(name: Region, what?: string): boolean {
  const found = what === undefined ? null : shownIn(boxOf(name), what)
  const entry = found ?? entryOf(name)
  if (!entry) return false
  press(entry)
  return true
}
function press(entry: HTMLElement): void {
  stopGoing()
  entry.focus()
  const box = entry.getBoundingClientRect()
  entry.dispatchEvent(
    new MouseEvent('click', {
      bubbles: true,
      cancelable: true,
      clientX: Math.round(box.left + 8),
      clientY: Math.round(box.bottom),
    }),
  )
}
const SWITCHER = '[aria-haspopup="menu"]'
export function openSpaces(): void {
  if (pressRegion('space', SWITCHER)) return
  workspace.showPanel('tree')
  requestAnimationFrame(() => {
    pressRegion('space', SWITCHER)
  })
}
const order = new KeptSwitch('orden:tab-order', 'use', 'strip')
export const tabCycle = {
  get byUse(): boolean {
    return order.on
  },
  setByUse: (on: boolean) => order.set(on),
}
let walk: Walk | null = null
let holding = false
function heard(event: KeyboardEvent) {
  holding = event.ctrlKey || event.metaKey || event.altKey
  if (walk && !holding) finish()
}
if (typeof window !== 'undefined' && 'addEventListener' in window) {
  window.addEventListener('keydown', heard, true)
  window.addEventListener('keyup', heard, true)
}
export function cycleTab(direction: number, mayUseOrder = false) {
  const tabs = workspace.tabsIn(workspace.panes.focusedId)
  const current = workspace.activeTabId
  const index = tabs.findIndex((tab) => tab.id === current)
  if (!current || index < 0) {
    backToTabs(tabs, direction)
    return
  }
  if (!mayUseOrder || !tabCycle.byUse) {
    const next = tabs[(index + direction + tabs.length) % tabs.length]
    if (next) workspace.activate(next.id)
    return
  }
  if (!walk) {
    walk = new Walk(
      tabs.map((tab) => tab.id),
      current,
      workspace.panes.used,
    )
    window.addEventListener('blur', finish)
    window.addEventListener('pointerdown', finish, true)
  }
  const next = walk.step(direction)
  if (next) workspace.activate(next)
  if (!holding) finish()
}
function backToTabs(tabs: readonly Tab[], direction: number) {
  const last = workspace.panes.lastOf(tabs.map((tab) => tab.id))
  const back = last ?? (direction > 0 ? tabs[0] : tabs.at(-1))?.id
  if (back) workspace.activate(back)
}
function finish() {
  window.removeEventListener('blur', finish)
  window.removeEventListener('pointerdown', finish, true)
  if (walk) workspace.panes.used = walk.ended(workspace.activeTabId)
  walk = null
}
