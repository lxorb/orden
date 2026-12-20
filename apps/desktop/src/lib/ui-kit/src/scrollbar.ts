import type { Attachment } from 'svelte/attachments'
import { dur, afterQuiet, onceAFrame } from '../../platform/src/api'

const LEAST = 28
const IDLE = 900
const SETTLING = 260
export interface Track {
  content: number
  visible: number
  at: number
  track: number
  least: number
  slack?: number
}
export interface Thumb {
  size: number
  offset: number
}
export function thumbFor(track: Track): Thumb | null {
  const scrolled = track.content - track.visible
  if (scrolled - (track.slack ?? 0) <= 1 || track.track <= 0) return null
  const size = Math.min(track.track, Math.max(track.least, (track.visible / track.content) * track.track))
  const room = Math.max(0, track.track - size)
  const along = Math.min(Math.max(track.at, 0), scrolled) / scrolled
  return { size, offset: along * room }
}
export function contentPerThumb(track: Track): number {
  const thumb = thumbFor(track)
  const room = thumb ? track.track - thumb.size : 0
  return room > 0 ? (track.content - track.visible) / room : 0
}
export interface OverlayScrollbar {
  settle(): void
  stop(): void
}
interface Drawing {
  measure(): void
  paint(): void
}
interface Fresh {
  scroller: HTMLElement
  host: HTMLElement | null
}
const freshening = new Map<HTMLElement, Fresh>()
const drawing = new Set<Drawing>()
function engineBarsRedrawn(fresh: readonly Fresh[]) {
  const placed = fresh.map(({ host }) => !host || getComputedStyle(host).position !== 'static')
  const kept = fresh.map(({ scroller }) => [scroller.style.overflowX, scroller.style.overflowY] as const)
  fresh.forEach(({ scroller, host }, at) => {
    if (host && !placed[at]) host.style.position = 'relative'
    scroller.style.overflow = 'hidden'
  })
  fresh[0]?.scroller.getBoundingClientRect()
  fresh.forEach(({ scroller }, at) => {
    const [overflowX = '', overflowY = ''] = kept[at] ?? []
    scroller.style.overflowX = overflowX
    scroller.style.overflowY = overflowY
  })
}
const frame = onceAFrame(() => {
  const fresh = [...freshening.values()].filter(({ scroller }) => scroller.isConnected)
  freshening.clear()
  engineBarsRedrawn(fresh)
  const now = [...drawing]
  drawing.clear()
  for (const one of now) one.measure()
  for (const one of now) one.paint()
})
function freshen(scroller: HTMLElement, host: HTMLElement | null) {
  freshening.set(scroller, { scroller, host: host ?? freshening.get(scroller)?.host ?? null })
  frame()
}
export interface Surface {
  content(): number
  visible(): number
  at(): number
  to(at: number): void
}
interface Placed {
  top: number
  height: number
  end: number
  slack: number
}
function barOn(host: HTMLElement, surface: Surface, placed: () => Placed) {
  const bar = document.createElement('div')
  bar.className = 'orden-scrollbar'
  const thumb = document.createElement('div')
  thumb.className = 'orden-scrollbar-thumb'
  bar.append(thumb)
  host.append(bar)
  const shown = { top: -1, height: -1, end: -1, needed: false, size: -1, offset: -1 }
  let seen: { top: number; height: number; end: number; thumb: Thumb | null } | null = null
  let held = false
  let near = false
  let laid = true
  let pointer: { x: number; y: number } | null = null
  let sensed: boolean | null = null
  let stopped = false
  const track = (slack = 0): Track => {
    const visible = surface.visible()
    return { content: surface.content(), visible, at: surface.at(), track: visible, least: LEAST, slack }
  }
  const measure = () => {
    if (laid) {
      laid = false
      const { top, height, end, slack } = placed()
      seen = { top, height, end, thumb: thumbFor(track(slack)) }
    }
    if (!pointer) return
    const box = bar.getBoundingClientRect()
    sensed = pointer.x >= box.left && pointer.x <= box.right && pointer.y >= box.top && pointer.y <= box.bottom
    pointer = null
  }
  const paint = () => {
    if (!seen || stopped) return
    if (sensed !== null) {
      hovered(sensed)
      sensed = null
    }
    const { top, height, end } = seen
    if (shown.top !== top || shown.height !== height || shown.end !== end) {
      Object.assign(shown, { top, height, end })
      bar.style.top = `${top}px`
      bar.style.height = `${height}px`
      bar.style.insetInlineEnd = `${end}px`
    }
    const needed = !!seen.thumb
    if (shown.needed !== needed) {
      shown.needed = needed
      bar.classList.toggle('is-needed', needed)
    }
    if (!seen.thumb) return
    const size = Math.round(seen.thumb.size)
    const offset = Math.round(seen.thumb.offset)
    if (shown.size !== size) thumb.style.height = `${(shown.size = size)}px`
    if (shown.offset !== offset) thumb.style.transform = `translateY(${(shown.offset = offset)}px)`
  }
  const drawn: Drawing = { measure, paint }
  const asked = () => {
    if (stopped) return
    drawing.add(drawn)
    frame()
  }
  const soon = () => {
    laid = true
    asked()
  }
  const dimming = afterQuiet(() => bar.classList.remove('is-lit'), IDLE)
  const easing = afterQuiet(
    () => bar.classList.remove('is-settling'),
    () => dur(SETTLING),
  )
  const light = () => {
    soon()
    bar.classList.add('is-lit')
    dimming.cancel()
    if (!held && !near) dimming()
  }
  const hovered = (over: boolean) => {
    if (over === near) return
    near = over
    if (near) {
      bar.classList.add('is-lit')
      dimming.cancel()
    } else if (!held) dimming()
  }
  const moving = (event: PointerEvent) => {
    if (event.pointerType === 'touch') return
    pointer = { x: event.clientX, y: event.clientY }
    asked()
  }
  const left = () => {
    pointer = sensed = null
    hovered(false)
  }
  const grab = (event: PointerEvent) => {
    const each = contentPerThumb(track())
    if (!each) return
    event.preventDefault()
    thumb.setPointerCapture(event.pointerId)
    held = true
    bar.classList.add('is-held')
    light()
    const from = { y: event.clientY, at: surface.at() }
    const move = (moved: PointerEvent) => surface.to(from.at + (moved.clientY - from.y) * each)
    const done = () => {
      held = false
      bar.classList.remove('is-held')
      light()
      thumb.removeEventListener('pointermove', move)
      thumb.removeEventListener('pointerup', done)
      thumb.removeEventListener('pointercancel', done)
    }
    thumb.addEventListener('pointermove', move)
    thumb.addEventListener('pointerup', done)
    thumb.addEventListener('pointercancel', done)
  }
  thumb.addEventListener('pointerdown', grab)
  host.addEventListener('pointermove', moving, { passive: true })
  host.addEventListener('pointerleave', left)
  soon()
  return {
    light,
    redraw: soon,
    settle: () => {
      bar.classList.add('is-settling')
      easing()
      light()
    },
    stop: () => {
      stopped = true
      drawing.delete(drawn)
      dimming.cancel()
      easing.cancel()
      thumb.removeEventListener('pointerdown', grab)
      host.removeEventListener('pointermove', moving)
      host.removeEventListener('pointerleave', left)
      bar.remove()
    },
  }
}
export function surfaceScrollbar(host: HTMLElement, surface: Surface): { moved(): void; stop(): void } {
  const bar = barOn(host, surface, () => ({ top: 0, height: surface.visible(), end: 0, slack: 0 }))
  host.addEventListener('pointerenter', bar.light)
  return {
    moved: bar.light,
    stop: () => {
      host.removeEventListener('pointerenter', bar.light)
      bar.stop()
    },
  }
}
export function overlayScrollbar(scroller: HTMLElement, host: HTMLElement): OverlayScrollbar {
  scroller.classList.add('orden-scrolls')
  freshen(scroller, host)
  const bar = barOn(
    host,
    {
      content: () => scroller.scrollHeight,
      visible: () => scroller.clientHeight,
      at: () => scroller.scrollTop,
      to: (at) => (scroller.scrollTop = at),
    },
    () => ({
      top: scroller.offsetTop,
      height: scroller.clientHeight,
      end: host.clientWidth - scroller.offsetLeft - scroller.clientWidth,
      slack: parseFloat(getComputedStyle(scroller).paddingBottom) || 0,
    }),
  )
  scroller.addEventListener('scroll', bar.light, { passive: true })
  scroller.addEventListener('pointerenter', bar.light)
  const watching = new ResizeObserver(() => bar.redraw())
  watching.observe(scroller)
  return {
    settle: bar.settle,
    stop: () => {
      watching.disconnect()
      scroller.removeEventListener('scroll', bar.light)
      scroller.removeEventListener('pointerenter', bar.light)
      bar.stop()
      scroller.classList.remove('orden-scrolls')
      freshen(scroller, null)
    },
  }
}
export function scrollbar(node: HTMLElement, _showing?: unknown) {
  const bar = overlayScrollbar(node, node.parentElement ?? node)
  return {
    update: () => bar.settle(),
    destroy: () => bar.stop(),
  }
}
export function fades(down = false): Attachment<HTMLElement> {
  return (node) => {
    node.dataset.fades = down ? 'down' : 'across'
    const measure = () => {
      const at = down ? node.scrollTop : Math.abs(node.scrollLeft)
      const seen = down ? node.clientHeight : node.clientWidth
      const whole = down ? node.scrollHeight : node.scrollWidth
      node.toggleAttribute('data-fade-start', at > 1)
      node.toggleAttribute('data-fade-end', at + seen < whole - 1)
    }
    const sizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    const watch = () => {
      sizes?.disconnect()
      sizes?.observe(node)
      for (const one of node.children) sizes?.observe(one)
      measure()
    }
    const kids = typeof MutationObserver === 'undefined' ? null : new MutationObserver(watch)
    kids?.observe(node, { childList: true })
    node.addEventListener('scroll', measure, { passive: true })
    watch()
    return () => {
      sizes?.disconnect()
      kids?.disconnect()
      node.removeEventListener('scroll', measure)
      for (const one of ['data-fades', 'data-fade-start', 'data-fade-end']) node.removeAttribute(one)
    }
  }
}
