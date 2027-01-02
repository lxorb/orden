import type { SettingsPartHost, SettingsPartView } from '@orden/contracts'
import { type Component, tick } from 'svelte'
import { mountInTab } from '../../platform/src/api'
import { holdsKeys } from './fullscreen.svelte'
import { each, hear } from './hear'
import { type Box, keptIn, popupRoom, type Size } from './popup-room'
import { tabThrough } from './tab-through'

const origins = new WeakMap<object, Element>()
function originOf(node: Node): Element | null {
  for (let up: Node | null = node; up; up = up.parentNode) {
    const origin = origins.get(up)
    if (origin) return origin
  }
  return null
}
export function layerHolds(held: Pick<Element, 'contains'> | null | undefined, target: Node | null): boolean {
  if (!held) return false
  let at: Node | null = target
  for (let step = 0; at && step < 32; step++) {
    if (held.contains(at)) return true
    at = originOf(at)
  }
  return false
}
interface Asks {
  take: () => void
  owe: () => void
}
const standing = new Map<Element, Asks | null>()
let last: HTMLElement | null = null
export function stand(node: Element, asks: Asks | null = null) {
  standing.delete(node)
  standing.set(node, asks)
  return { destroy: () => void standing.delete(node) }
}
function keeps(): void {
  const at = document.activeElement
  const nowhere = at === null || at === document.body
  const gone = last && !(last.isConnected && holdsKeys(last))
  const all = [...standing].filter(([one]) => holdsKeys(one)).reverse()
  const modal = all.findIndex(([one]) => one.matches('[aria-modal="true"]'))
  if (modal < 0 || at?.closest('[data-notices]') || (nowhere && !gone)) return
  const over = all.slice(0, modal + 1)
  if (over.some(([one]) => layerHolds(one, at))) {
    last = at instanceof HTMLElement ? at : null
    return
  }
  if (!nowhere) over.at(-1)?.[1]?.owe()
  const asked = over.findIndex(([, asks]) => asks)
  if (over.slice(0, asked + 1).some(([one]) => layerHolds(one, last))) last?.focus({ preventScroll: true })
  if (document.activeElement !== last) over[asked]?.[1]?.take()
}
const keepsOnceDrawn = () => void tick().then(keeps)
if (typeof window !== 'undefined' && 'document' in window) {
  hear(document, { focusin: keepsOnceDrawn, focusout: keepsOnceDrawn }, true)
}
export function leaveField(held: Element): void {
  const at = document.activeElement
  if (at instanceof HTMLElement && held.contains(at)) at.blur()
}
function takeOff(node: HTMLElement): void {
  leaveField(node)
  node.remove()
}
export function portal(node: HTMLElement) {
  if (node.parentElement) origins.set(node, node.parentElement)
  document.body.append(node)
  return { destroy: () => takeOff(node) }
}
type Side = 'below' | 'above' | 'left' | 'right'
type Align = 'start' | 'middle' | 'end'
const OTHER: Record<Side, Side> = { below: 'above', above: 'below', left: 'right', right: 'left' }
const ROOM = '--hung-room'
export interface Hanging {
  side?: Side
  align?: Align
  gap?: number
  inset?: number | `--${string}`
  stretch?: boolean
  firm?: boolean
  from?: HTMLElement | null
  at?: Box | null
}
export function boxOf(opener: Element): Box {
  const { left, right } = opener.getBoundingClientRect()
  const { top, bottom } = (opener.closest('.orden-field') ?? opener).getBoundingClientRect()
  return { left, top, right, bottom }
}
const LEAST = 120
export function placeOf(
  at: Box,
  size: Size,
  room: Box,
  hanging: { side: Side; gap: number; inset: number; align?: Align; firm?: boolean },
  rtl: boolean,
): { left: number; top: number; side: Side; most: number } {
  const { gap, inset, align = 'start', firm = false } = hanging
  const upright = hanging.side === 'below' || hanging.side === 'above'
  const free: Record<Side, number> = {
    below: room.bottom - at.bottom - gap,
    above: at.top - gap - room.top,
    right: room.right - at.right - gap,
    left: at.left - gap - room.left,
  }
  const needed = firm ? LEAST : upright ? size.height : size.width
  const both = [hanging.side, OTHER[hanging.side]].sort((a, b) => free[b] - free[a])
  const side = [hanging.side, OTHER[hanging.side]].find((one) => free[one] >= needed) ?? both[0] ?? hanging.side
  const point = at.left === at.right && at.top === at.bottom
  const most = upright && !point ? Math.max(LEAST, free[side]) : room.bottom - room.top
  const width = size.width
  const height = Math.min(size.height, most)
  const along = (from: number, to: number, long: number, back: boolean) => {
    if (align === 'middle') return (from + to - long) / 2
    return back === (align === 'start') ? to - inset - long : from + inset
  }
  const across = along(at.left, at.right, width, rtl)
  const down = along(at.top, at.bottom, height, false)
  const spots: Record<Side, { left: number; top: number }> = {
    below: { left: across, top: at.bottom + gap },
    above: { left: across, top: at.top - gap - height },
    right: { left: at.right + gap, top: down },
    left: { left: at.left - gap - width, top: down },
  }
  const { x, y } = keptIn(room, spots[side].left, spots[side].top, { width, height })
  return { left: x, top: y, side, most }
}
export function inSight(at: Box, clips: readonly Box[]): boolean {
  const { left, top, right, bottom } = clips.reduce(
    (seen, clip) => ({
      left: Math.max(seen.left, clip.left),
      top: Math.max(seen.top, clip.top),
      right: Math.min(seen.right, clip.right),
      bottom: Math.min(seen.bottom, clip.bottom),
    }),
    at,
  )
  return right >= left && bottom >= top
}
function clipsOf(node: HTMLElement): HTMLElement[] {
  const found: HTMLElement[] = []
  for (let up = node.parentElement; up && up !== document.body; up = up.parentElement) {
    const style = getComputedStyle(up)
    if (style.overflowX !== 'visible' || style.overflowY !== 'visible') found.push(up)
  }
  return found
}
function drawn(node: Element): boolean {
  if (typeof node.checkVisibility !== 'function') return true
  return node.checkVisibility({ visibilityProperty: true })
}
function moving(): boolean {
  if (typeof document.getAnimations !== 'function') return false
  return document
    .getAnimations()
    .some((one) => one.playState === 'running' && one.effect?.getComputedTiming().endTime !== Infinity)
}
function holderOf(node: HTMLElement): HTMLElement | null {
  for (let up = node.parentElement; up && up !== document.body; up = up.parentElement) {
    if (getComputedStyle(up).position !== 'static') return up
  }
  return node.parentElement
}
export function hang(node: HTMLElement, hanging: Hanging | null = {}) {
  if (!hanging) return {}
  let options = hanging
  const from = options.at ? null : (options.from ?? holderOf(node))
  const origin = from ?? node.parentElement
  if (!origin) return {}
  const clips = from ? clipsOf(from) : []
  origins.set(node, origin)
  const focused = node.contains(document.activeElement) ? document.activeElement : null
  document.body.append(node)
  node.style.position = 'fixed'
  node.style.inset = 'auto'
  node.style.margin = '0'
  node.dataset.hung = ''
  const { destroy: falls } = stand(node)
  let frame = 0
  const put = (what: string, value: string) => {
    if (node.style.getPropertyValue(what) !== value) node.style.setProperty(what, value)
  }
  const place = () => {
    frame = 0
    const at = options.at ?? (from && boxOf(from))
    if (!at || !origin.isConnected) return
    const seen =
      !from ||
      (drawn(from) &&
        inSight(
          at,
          clips.map((one) => one.getBoundingClientRect()),
        ))
    put('visibility', seen ? '' : 'hidden')
    if (options.stretch) put('width', `${at.right - at.left}px`)
    const style = getComputedStyle(origin)
    const [tall, cap] = [node.offsetHeight, parseFloat(node.style.getPropertyValue(ROOM))]
    const inset =
      typeof options.inset === 'string' ? parseFloat(style.getPropertyValue(options.inset)) || 0 : (options.inset ?? 0)
    const spot = placeOf(
      at,
      { width: node.offsetWidth, height: tall >= cap - 1 ? Infinity : tall },
      popupRoom(),
      {
        side: options.side ?? 'below',
        gap: options.gap ?? 4,
        inset,
        align: options.align ?? 'start',
        firm: options.firm ?? false,
      },
      style.direction === 'rtl',
    )
    put(ROOM, `${spot.most}px`)
    put('left', `${spot.left}px`)
    put('top', `${spot.top}px`)
    if (node.dataset.side !== spot.side) node.dataset.side = spot.side
    if (moving()) soon()
  }
  const soon = () => {
    frame ||= requestAnimationFrame(place)
  }
  place()
  if (focused instanceof HTMLElement) focused.focus({ preventScroll: true })
  const moved = ['scroll', 'resize', 'transitionrun', 'animationstart'] as const
  const unheard = hear(window, each(moved, soon), { capture: true, passive: true })
  const sized = typeof ResizeObserver === 'function' ? new ResizeObserver(place) : null
  const untabbed = from ? tabThrough(node, from) : null
  const styled = new MutationObserver(soon)
  sized?.observe(node)
  for (let up: HTMLElement | null = from; up; up = up.parentElement) {
    sized?.observe(up)
    styled.observe(up, { attributeFilter: ['style', 'class'] })
  }
  return {
    update(next: Hanging | null = {}) {
      options = next ?? {}
      place()
    },
    destroy() {
      cancelAnimationFrame(frame)
      unheard()
      untabbed?.()
      sized?.disconnect()
      styled.disconnect()
      falls()
      takeOff(node)
    },
  }
}
export function partView<Props extends Record<string, unknown>>(
  component: Component<Props>,
  props: (host: SettingsPartHost) => Props,
): SettingsPartView {
  return {
    show: (target, host) => {
      if (!(target instanceof HTMLElement)) return () => undefined
      return mountInTab(component, target, props(host))
    },
  }
}
