import type { SettingsPartHost, SettingsPartView } from '@orden/contracts'
import type { Component } from 'svelte'
import { mountInTab } from '../../platform/src/api'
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
export interface Hanging {
  side?: Side
  align?: Align
  gap?: number
  inset?: number | `--${string}`
  stretch?: boolean
  from?: HTMLElement | null
}
export function placeOf(
  at: Box,
  size: Size,
  room: Box,
  hanging: { side: Side; gap: number; inset: number; align?: Align },
  rtl: boolean,
): { left: number; top: number; side: Side } {
  const { gap, inset, align = 'start' } = hanging
  const { width, height } = size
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
  const fits = (side: Side) => {
    const { left, top } = spots[side]
    if (side === 'below' || side === 'above') return top >= room.top && top + height <= room.bottom
    return left >= room.left && left + width <= room.right
  }
  const other = OTHER[hanging.side]
  const side = !fits(hanging.side) && fits(other) ? other : hanging.side
  const { x, y } = keptIn(room, spots[side].left, spots[side].top, size)
  return { left: x, top: y, side }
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
export function hang(node: HTMLElement, hanging: Hanging = {}) {
  let options = hanging
  const from = options.from ?? holderOf(node)
  if (!from) return {}
  const clips = clipsOf(from)
  origins.set(node, from)
  const focused = node.contains(document.activeElement) ? document.activeElement : null
  document.body.append(node)
  node.style.position = 'fixed'
  node.style.inset = 'auto'
  node.style.margin = '0'
  node.dataset.hung = ''
  let frame = 0
  const put = (what: 'visibility' | 'width' | 'left' | 'top', value: string) => {
    if (node.style[what] !== value) node.style[what] = value
  }
  const place = () => {
    frame = 0
    if (!from.isConnected) return
    const at = from.getBoundingClientRect()
    const seen =
      drawn(from) &&
      inSight(
        at,
        clips.map((one) => one.getBoundingClientRect()),
      )
    put('visibility', seen ? '' : 'hidden')
    if (options.stretch) put('width', `${at.right - at.left}px`)
    const style = getComputedStyle(from)
    const inset =
      typeof options.inset === 'string' ? parseFloat(style.getPropertyValue(options.inset)) || 0 : (options.inset ?? 0)
    const spot = placeOf(
      at,
      { width: node.offsetWidth, height: node.offsetHeight },
      popupRoom(),
      { side: options.side ?? 'below', gap: options.gap ?? 4, inset, align: options.align ?? 'start' },
      style.direction === 'rtl',
    )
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
  const untabbed = tabThrough(node, from)
  const styled = new MutationObserver(soon)
  sized?.observe(node)
  for (let up: HTMLElement | null = from; up; up = up.parentElement) {
    sized?.observe(up)
    styled.observe(up, { attributeFilter: ['style', 'class'] })
  }
  return {
    update(next: Hanging = {}) {
      options = next
      soon()
    },
    destroy() {
      cancelAnimationFrame(frame)
      unheard()
      untabbed()
      sized?.disconnect()
      styled.disconnect()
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
