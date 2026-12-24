import type { SettingsPartHost, SettingsPartView } from '@orden/contracts'
import type { Component } from 'svelte'
import { mountInTab } from '../../platform/src/api'
import { each, hear } from './hear'
import { type Box, popupRoom, type Size } from './popup-room'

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
export interface Hanging {
  side?: 'below' | 'above'
  align?: 'start' | 'end'
  gap?: number
  inset?: number | `--${string}`
  stretch?: boolean
  from?: HTMLElement | null
}
export function placeOf(
  at: Box,
  size: Size,
  room: Box,
  hanging: { side: 'below' | 'above'; gap: number; inset: number; align?: 'start' | 'end' },
  rtl: boolean,
): { left: number; top: number; side: 'below' | 'above' } {
  const { gap, inset } = hanging
  const width = size.width
  const fromRight = rtl !== (hanging.align === 'end')
  const start = fromRight ? at.right - inset - width : at.left + inset
  const left = Math.max(room.left, Math.min(start, room.right - width))
  const below = at.bottom + gap
  const above = at.top - gap - size.height
  const fitsBelow = below + size.height <= room.bottom
  const fitsAbove = above >= room.top
  const side = fitsBelow === fitsAbove ? hanging.side : fitsBelow ? 'below' : 'above'
  return { left, top: side === 'below' ? below : above, side }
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
  const sized = typeof ResizeObserver === 'function' ? new ResizeObserver(soon) : null
  sized?.observe(node)
  for (let up: HTMLElement | null = from; up && up !== document.body; up = up.parentElement) sized?.observe(up)
  return {
    update(next: Hanging = {}) {
      options = next
      soon()
    },
    destroy() {
      cancelAnimationFrame(frame)
      unheard()
      sized?.disconnect()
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
