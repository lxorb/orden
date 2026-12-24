import type { Attachment } from 'svelte/attachments'
import { onceAFrame } from '../../platform/src/api'
import { byHand } from './by-hand'
import { drags } from './drags'
import { hear, together } from './hear'

const LEAST = 28
export interface Track {
  content: number
  visible: number
  at: number
  track: number
  least: number
  slack?: number
}
interface Thumb {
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
  redraw(): void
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
  const kept = fresh.map(({ scroller: { style } }) => ({ overflowX: style.overflowX, overflowY: style.overflowY }))
  fresh.forEach(({ scroller, host }, at) => {
    if (host && !placed[at]) host.style.position = 'relative'
    scroller.style.overflow = 'hidden'
  })
  fresh[0]?.scroller.getBoundingClientRect()
  fresh.forEach(({ scroller }, at) => Object.assign(scroller.style, kept[at]))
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
type Placed = Record<'top' | 'height' | 'end' | 'slack', number>
function barOn(host: HTMLElement, surface: Surface, placed: () => Placed, over = host, ear = host) {
  const bar = document.createElement('div')
  bar.className = 'orden-scrollbar'
  const thumb = document.createElement('div')
  thumb.className = 'orden-scrollbar-thumb'
  bar.append(thumb)
  host.append(bar)
  const shown = { top: -1, height: -1, end: -1, needed: false, size: -1, offset: -1 }
  let seen: (Placed & { thumb: Thumb | null }) | null = null
  let held = false
  let near = false
  let acting = false
  let entered = false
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
      const at = placed()
      seen = { ...at, thumb: thumbFor(track(at.slack)) }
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
  const hand = byHand(ear, (now) => {
    acting = now
    if (!acting && !held && !near) bar.classList.remove('is-lit')
  })
  const light = () => {
    soon()
    bar.classList.add('is-lit')
    hand.acts()
  }
  const scrolled = () => {
    soon()
    if (acting) light()
  }
  const ended = () => {
    acting &&= ear.matches(':active')
  }
  const hovered = (on: boolean) => {
    if (on === near) return
    near = on
    if (near) bar.classList.add('is-lit')
    hand.acts()
  }
  const moving = (event: PointerEvent) => {
    if (event.pointerType === 'touch') return
    if (entered) light()
    entered = false
    pointer = { x: event.clientX, y: event.clientY }
    asked()
  }
  const left = () => {
    pointer = sensed = null
    hovered(false)
  }
  const grip = drags(thumb, {
    lift(down) {
      const each = contentPerThumb(track())
      if (!each) return null
      down.preventDefault()
      const was = surface.at()
      const holds = (on: boolean) => {
        held = on
        bar.classList.toggle('is-held', on)
        light()
      }
      holds(true)
      return {
        move: (to) => surface.to(was + (to.clientY - down.clientY) * each),
        drop: () => holds(false),
        undone() {
          surface.to(was)
          holds(false)
        },
      }
    },
  })
  const unheard = together(
    hear(over, { pointerenter: () => (entered = true) }, { passive: true }),
    hear(host, { pointermove: moving, pointerleave: left }, { passive: true }),
  )
  soon()
  return {
    scrolled,
    ended,
    redraw: soon,
    stop: () => {
      grip.destroy()
      stopped = true
      drawing.delete(drawn)
      hand.stop()
      unheard()
      bar.remove()
    },
  }
}
export function surfaceScrollbar(host: HTMLElement, surface: Surface): { moved(): void; stop(): void } {
  const bar = barOn(host, surface, () => ({ top: 0, height: surface.visible(), end: 0, slack: 0 }))
  return { moved: bar.scrolled, stop: bar.stop }
}
export function overlayScrollbar(scroller: HTMLElement, host: HTMLElement, ear = host): OverlayScrollbar {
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
    scroller,
    ear,
  )
  const unheard = hear(scroller, { scroll: bar.scrolled, scrollend: bar.ended }, { passive: true })
  const watching = new ResizeObserver(() => bar.redraw())
  watching.observe(scroller)
  return {
    redraw: bar.redraw,
    stop: () => {
      watching.disconnect()
      unheard()
      bar.stop()
      scroller.classList.remove('orden-scrolls')
      freshen(scroller, null)
    },
  }
}
export function scrollbar(node: HTMLElement, _showing?: unknown) {
  const bar = overlayScrollbar(node, node.parentElement ?? node)
  return {
    update: () => bar.redraw(),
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
    const unheard = hear(node, { scroll: measure }, { passive: true })
    watch()
    return () => {
      sizes?.disconnect()
      kids?.disconnect()
      unheard()
      for (const one of ['data-fades', 'data-fade-start', 'data-fade-end']) node.removeAttribute(one)
    }
  }
}
