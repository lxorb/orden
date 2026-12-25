import { boxOfPane, paneAround } from '../../panes/src/api'
import { IN_A_PAGE, isDesktop, keyboardBack } from '../../platform/src/api'
import type { Panel } from '../../session/src/api'
import { takesWords } from '../../ui-kit/src/api'
import { agentMarks } from './agent-marks.svelte'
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
function boxOf(name: Region): HTMLElement | null {
  for (const found of document.querySelectorAll<HTMLElement>(`[data-region="${name}"]`)) {
    if (!standing(found)) continue
    if (found.dataset.panel !== undefined && found.dataset.panel !== workspace.panel) continue
    const pane = found.dataset.strip ?? paneAround(found)?.id
    if (pane !== undefined && pane !== workspace.panes.focusedId) continue
    return found
  }
  return null
}
function regionsOn(): Region[] {
  return REGIONS.filter((name) => boxOf(name) !== null)
}
function regionHere(): Region | null {
  const at = document.activeElement
  const box = at instanceof Element ? at.closest('[data-region],[data-note-head]') : null
  if (!box) return document.documentElement.hasAttribute(IN_A_PAGE) ? 'editor' : null
  const name = box.getAttribute('data-region') ?? 'editor'
  return isRegion(name) ? name : null
}
function within(name: Region, panel?: Panel): HTMLElement | null {
  const region = boxOf(name)
  return (panel ? region?.querySelector<HTMLElement>(`[data-panel="${panel}"]`) : null) ?? region
}
function entryOf(name: Region, panel?: Panel): HTMLElement | null {
  const own = within(name, panel)
  const region = own ?? (name === 'editor' ? boxOfPane(workspace.panes.focusedId) : null)
  const box = shownIn(region, '.column.is-active') ?? region
  if (!box) return null
  const writing = shownIn(box, '.cm-content, .xterm textarea, [data-entry]')
  if (writing) return writing
  for (const one of box.querySelectorAll<HTMLElement>(FOCUSABLE)) {
    if (!own && one.closest('[data-region],[data-note-head]')) continue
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
function focusRegion(name: Region, panel?: Panel, still = false): boolean {
  stopGoing()
  const entry = entryOf(name, panel)
  if (!entry) return false
  const page = entry.dataset.webTab
  if (page !== undefined) {
    void keyboardBack(page)
    return true
  }
  entry.focus({ preventScroll: still })
  return document.activeElement === entry
}
export function focusEditor(still = false): boolean {
  const tab = workspace.active
  if (tab?.kind !== 'web' || !isDesktop || workspace.isNewTab(tab)) return focusRegion('editor', undefined, still)
  stopGoing()
  void keyboardBack(tab.id)
  return true
}
export function unaskedLeavesKeyboard(): boolean {
  const { unasked, focusedId } = workspace.panes
  const at = document.activeElement
  return unasked && takesWords(at) && !boxOfPane(focusedId)?.contains(at)
}
export function focusShown(): boolean {
  return going !== null || focusEditor(true)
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
