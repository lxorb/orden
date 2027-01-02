import type { TabKind } from '@orden/contracts'
import { tick } from 'svelte'
import { breathe, IN_A_PAGE } from '../../platform/src/api'
import { holdsKeys } from './fullscreen.svelte'
import { each, hear } from './hear'
import { overlays } from './overlays'
import { stand } from './portal'
import { stopsIn } from './tab-through'
import { viewport } from './viewport.svelte'

export interface Showing {
  kind: TabKind
  reading: boolean
}
interface Claims {
  overlaid: boolean
  renaming: boolean
  touch: boolean
}
const WORDLESS = /^(button|checkbox|color|file|hidden|image|radio|range|reset|submit)$/
const isField = (target: EventTarget | null): target is HTMLInputElement | HTMLTextAreaElement =>
  target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement
export function takesWords(target: EventTarget | null): boolean {
  if (target instanceof Element && target.closest('[inert]')) return false
  if (isField(target)) return !target.readOnly && !target.disabled && !WORDLESS.test(target.type)
  return target instanceof HTMLElement && target.isContentEditable
}
let asked = false
let pressed: EventTarget | null = null
let walked: Element | null = null
export function asks(): void {
  asked = true
  walked = null
}
export function staysOn(list: Element): void {
  if (overlays.keyed > 0) return
  asked = false
  walked = list
}
const inList = (at: EventTarget | null): boolean => at instanceof Node && walked?.contains(at) === true
const keeps = (at: Element | null): boolean => takesWords(at) || inList(at)
export const keysFrom = () =>
  (document.activeElement === document.body && pressed instanceof Element
    ? pressed
    : document.activeElement) as HTMLElement | null
export const front = { chosen: (): unknown => null }
export function frontTakes(at: { focus: (how?: FocusOptions) => unknown } | null | undefined): void {
  front.chosen()
  if (asked || !(takesWords(pressed) || keeps(document.activeElement))) at?.focus({ preventScroll: true })
}
export function frontAwaited(pane: HTMLElement | null): void {
  const from = document.activeElement
  if (!pane || !from || from === pane || from === document.body || overlays.keyed > 0 || keeps(from)) return
  standOn(pane)
}
function standOn(box: HTMLElement): void {
  box.tabIndex = -1
  box.focus({ preventScroll: true })
  box.addEventListener('focusout', () => box.removeAttribute('tabindex'), { once: true })
}
const LISTS = 'ul, ol, [role="list"], [role="listbox"], [role="tree"], [data-rows]'
const listOf = (at: Element | null | undefined) =>
  at?.closest<HTMLElement>('[data-rows]') ?? at?.closest<HTMLElement>(LISTS) ?? null
export function placesOf(at: HTMLElement | null): HTMLElement[] {
  const list = listOf(at)
  if (!at || !list) return at ? [at] : []
  const rows = list.dataset.rows ? [...list.querySelectorAll<HTMLElement>(list.dataset.rows)] : []
  const after = rows.filter((row) => at.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING)
  const before = rows.slice(0, rows.length - after.length).reverse()
  return [at, ...before.slice(0, 1), ...after, ...before, list]
}
let handing = false
export const handingBack = (): boolean => handing
export function handedBack(places: readonly HTMLElement[]): boolean {
  const before = asked
  const was = document.activeElement
  handing = true
  const to = places.find((one, at) => {
    if (!holdsKeys(one)) return false
    if (one.matches(LISTS) && !one.hasAttribute('tabindex')) standOn(one)
    else one.focus({ preventScroll: at > 0 })
    return document.activeElement !== was
  })
  handing = false
  asked = before
  const list = to === places[0] ? null : listOf(to)
  if (list) staysOn(list)
  return to !== undefined
}
export function typeInto(field: HTMLInputElement | HTMLTextAreaElement, typed: string): void {
  const end = field.value.length
  try {
    field.setRangeText(typed, field.selectionStart ?? end, field.selectionEnd ?? end, 'end')
  } catch {
    field.value += typed
  }
  field.dispatchEvent(new Event('input', { bubbles: true }))
}
let holds = 0
let words = ''
let from: HTMLElement | null = null
let field: HTMLInputElement | null = null
let falls = (): void => undefined
let pickedAgain = (): void => undefined
function pickedIn(at: HTMLElement | null): () => void {
  const now = getSelection()
  if (!at?.isContentEditable || !now?.rangeCount) return () => undefined
  const range = now.getRangeAt(0).cloneRange()
  const backward = now.anchorNode !== range.startContainer || now.anchorOffset !== range.startOffset
  return () => {
    if (document.activeElement !== at) return
    const { startContainer, startOffset, endContainer, endOffset } = range
    if (backward) getSelection()?.setBaseAndExtent(endContainer, endOffset, startContainer, startOffset)
    else getSelection()?.setBaseAndExtent(startContainer, startOffset, endContainer, endOffset)
  }
}
function take(): void {
  if (field) return
  from = keysFrom()
  pickedAgain = pickedIn(from)
  field = document.createElement('input')
  field.className = 'orden-said'
  field.value = words
  document.body.append(field)
  falls = stand(field).destroy
  field.focus({ preventScroll: true })
}
function giveBack(): void {
  if (!field) return
  const had = document.activeElement === field
  words = had ? field.value : ''
  if (had) {
    handedBack(placesOf(from))
    pickedAgain()
  }
  falls()
  field.remove()
  field = null
  void breathe().then(() => {
    if (!field) words = ''
  })
}
export function holdKeys(): () => void {
  if (typeof document === 'undefined' || viewport.touch) return () => undefined
  let held = true
  holds++
  void Promise.resolve().then(() => {
    if (held) take()
  })
  return () => {
    if (!held) return
    held = false
    if (--holds === 0) giveBack()
  }
}
export async function typeAhead(): Promise<void> {
  await tick()
  const typed = words
  if (field || !typed) return
  const at = document.activeElement
  if (at === from || !isField(at) || !takesWords(at)) return
  words = ''
  typeInto(at, typed)
}
let acts = 0
export const readerActs = (): number => acts
function heard(event: Event): void {
  const act = event.isTrusted && event.type !== 'focusin' && event.type !== 'beforeinput'
  if (act) acts += 1
  if (event.type === 'wheel') return
  pressed = event.type === 'pointerdown' ? event.target : null
  const { key } = event as KeyboardEvent
  if (takesWords(event.target) || key === 'Escape') asked = false
  else if (act && !(inList(event.target) && key && key !== 'Enter' && key !== ' ')) asks()
}
if (typeof document !== 'undefined' && 'addEventListener' in document) {
  const kinds = ['keydown', 'beforeinput', 'pointerdown', 'focusin', 'wheel'] as const
  hear(document, each(kinds, heard), { capture: true, passive: true })
}
export function letFieldGo(): void {
  const at = document.activeElement
  if (overlays.keyed > 0 || at === document.body || !(at instanceof HTMLElement)) return
  const selection = getSelection()
  const anchor = selection?.anchorNode
  if (selection && !selection.isCollapsed && anchor && at.contains(anchor)) {
    selection.removeAllRanges()
  }
  at.blur()
}
export function takesCaret(showing: Showing | null, claims: Claims): boolean {
  if (showing?.kind !== 'note' || showing.reading) return false
  return !claims.overlaid && !claims.renaming && !claims.touch
}

function lands(node: HTMLElement): HTMLElement | null {
  if (node.matches('[data-lands]')) return node
  if (document.documentElement.hasAttribute('data-touch')) {
    return node.matches('.orden-host[tabindex]') ? node : null
  }
  return node.querySelector<HTMLElement>(':is([data-lands], [autofocus]):not(:disabled)')
}
const opened = new WeakMap<Element, HTMLElement[]>()
function wayBack(): HTMLElement[] {
  const from = document.documentElement.hasAttribute(IN_A_PAGE) ? null : keysFrom()
  const places = placesOf(from)
  for (let over = from; over; over = over.parentElement)
    places.push(...(opened.get(over) ?? (over.hasAttribute('tabindex') ? [over] : [])))
  return places
}
export function trap(node: HTMLElement, holds = true) {
  if (!holds) return { destroy: () => undefined }
  let falls: () => void = () => undefined
  const owe = () => void opened.set(node, [...new Set([...wayBack(), ...(opened.get(node) ?? [])])])
  function rise() {
    falls = stand(node, { take, owe }).destroy
    opened.set(node, wayBack())
    take()
  }
  function take() {
    if (node.contains(document.activeElement)) return
    const first = lands(node) ?? stopsIn(node)[0]
    if (first) first.focus()
    else {
      if (!node.hasAttribute('tabindex')) node.tabIndex = -1
      node.focus()
    }
  }
  rise()
  function onKey(event: KeyboardEvent) {
    if (event.key !== 'Tab') return
    const stops = stopsIn(node)
    const [edge, turn] = event.shiftKey ? [stops[0], stops.at(-1)] : [stops.at(-1), stops[0]]
    const at = document.activeElement
    if (edge && at !== edge && node.contains(at)) return
    event.preventDefault()
    turn?.focus()
  }
  const unheard = hear(node, { keydown: onKey })
  function ours(): boolean {
    const at = document.activeElement
    if (at === null || at === document.body || at === document.documentElement) return true
    return node.contains(at)
  }
  function giveBack() {
    falls()
    if (ours()) handedBack(opened.get(node) ?? [])
  }
  const leaving = new MutationObserver(() => {
    if (node.inert) giveBack()
    else rise()
  })
  leaving.observe(node, { attributeFilter: ['inert'] })
  return {
    destroy() {
      leaving.disconnect()
      unheard()
      giveBack()
    },
  }
}
