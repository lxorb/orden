import { mount, unmount } from 'svelte'
import { overlays, penDown, viewport } from '../../ui-kit/src/api'
import { dur, isDesktop, isMobile, log } from '../../platform/src/api'
import { webPages, untilLoaded } from '@orden/contracts'
import type { Tab } from '../../documents/src/api'
import { boxOfPane, paneAround } from '../../panes/src/api'
import { workspace } from '../../workspace/src/api'
import { swipeChoice } from './choice.svelte'
import { chainOf, taken } from './edge'
import { QUIET, SETTLE, type Shown, type Side, type Source, Swipe } from './gesture'
import { type Room, swiping } from './shown.svelte'
import { Slid } from './slid'
import SwipeArrow from './SwipeArrow.svelte'

const SIDE = 24
export const PLAYS = 210
export const HOLD = 4_000
const KEPT: Record<Side, boolean> = { left: true, right: true }
const NEITHER: Record<Side, boolean> = { left: false, right: false }
export interface Heard {
  tab: Tab
  source: Source
  dx: number
  dy: number
  at: number
  happened: number
  scrolls: Record<Side, boolean>
}
interface Live {
  swipe: Swipe
  tab: Tab
  source: Source
  told: boolean
  shown: boolean
  decided: 'went' | 'stayed' | null
  swallowed: boolean
  first: number
  at: number
  happened: number
  heardAt: number
  scrolls: Record<Side, boolean>
  room: Room | null
}
let live: Live | null = null
let outBy = Infinity
let timer: ReturnType<typeof setTimeout> | undefined
let settling = 0
const pad = { known: false, down: false }
function goes(tab: Tab): Record<Side, boolean> {
  if (tab.kind !== 'web') return { left: tab.canGoBack, right: tab.canGoForward }
  const page = webPages().of(tab.id)
  return { left: page.back, right: page.forward }
}
function roomOf(pane: HTMLElement): Room {
  const page = pane.querySelector('.hole')
  const box = (page ?? pane).getBoundingClientRect()
  const head = page ? null : Array.from(pane.children).find((one) => one.classList.contains('head'))
  const top = head ? Math.max(box.top, head.getBoundingClientRect().bottom) : box.top
  return { x: box.left, y: top, width: box.width, height: box.bottom - top }
}
function draw(one: Live, { phase, side, progress, travel }: Shown) {
  if (!one.room) {
    const pane = boxOfPane(one.tab.paneId)
    if (!pane) return
    one.room = roomOf(pane)
  }
  swiping.tab = one.tab.id
  swiping.pane = one.tab.paneId
  swiping.room = one.room
  swiping.side = side
  swiping.stage = phase === 'went' ? 'went' : phase === 'stayed' ? 'stayed' : 'tracking'
  swiping.progress = progress
  swiping.travel = travel
  swiping.turn++
}
const endsBy = (one: Live) => one.heardAt + (one.told ? HOLD : QUIET)
function pass() {
  const now = performance.now()
  if (live && now >= endsBy(live)) {
    if (live.told) end('dropped')
    else end('lifted', live.at + QUIET)
  }
  if (now >= outBy) gone()
  wake()
}
function wake() {
  clearTimeout(timer)
  const next = Math.min(outBy, live ? endsBy(live) : Infinity)
  if (next < Infinity) timer = setTimeout(pass, Math.max(0, next - performance.now()))
}
function gone() {
  outBy = Infinity
  swiping.tab = null
  swiping.pane = null
  swiping.room = null
  swiping.progress = 0
  swiping.travel = 0
  swiping.turn++
}
function decide(one: Live, phase: 'went' | 'stayed', side: Side) {
  one.decided = phase
  if (one.shown) {
    swiping.stage = phase
    swiping.turn++
    outBy = performance.now() + dur(PLAYS)
  }
  if (phase !== 'went') return
  if (side === 'left') workspace.goBack(one.tab.id)
  else workspace.goForward(one.tab.id)
}
export function heard(step: Heard): void {
  if (!swipeChoice.on) {
    end('dropped')
    return
  }
  if (step.source === 'touchpad' && pad.known && !pad.down) return
  if (live && (live.tab.id !== step.tab.id || live.source !== step.source)) end('lifted')
  const now = performance.now()
  const told = step.source === 'touch' || pad.known
  live ??= {
    swipe: new Swipe(step.source, () => ({ width: innerWidth, height: innerHeight }), told),
    tab: step.tab,
    source: step.source,
    told,
    shown: false,
    decided: null,
    swallowed: !told && step.happened < settling,
    first: step.at,
    at: step.at,
    happened: step.happened,
    heardAt: now,
    scrolls: step.scrolls,
    room: null,
  }
  live.at = step.at
  live.happened = step.happened
  live.heardAt = now
  live.scrolls = step.scrolls
  if (!live.swallowed) turned(live, step)
  wake()
}
function turned(one: Live, { dx, dy, at, scrolls }: Heard) {
  const shown = one.swipe.turn({ dx, dy, at, scrolls, goes: goes(one.tab) })
  if (shown.phase === 'tracking' || shown.phase === 'gathering') {
    if (shown.phase === 'tracking' || shown.travel > 0) {
      one.shown = true
      outBy = Infinity
    }
    if (one.shown) draw(one, shown)
  } else if (!one.decided) landed(one, shown)
}
function landed(one: Live, shown: Shown) {
  if (one.shown && shown.phase !== 'content') draw(one, shown)
  decide(one, shown.phase === 'went' ? 'went' : 'stayed', shown.side)
}
function end(how: 'lifted' | 'dropped', at?: number): void {
  const one = live
  live = null
  if (one && !one.swallowed) settle(one, how, at)
  wake()
}
function settle(one: Live, how: 'lifted' | 'dropped', at?: number) {
  if (how === 'lifted') {
    const when = at ?? one.at + (performance.now() - one.heardAt)
    const shown = one.swipe.lift(when)
    if (!one.decided && shown.phase !== 'idle') landed(one, shown)
    if (one.decided === 'went' && !one.told) settling = one.happened + (when - one.at) + SETTLE
  }
  if (one.shown && !one.decided) decide(one, 'stayed', one.swipe.shown.side)
}
export function touchpad(fingers: number): void {
  pad.known = true
  if (fingers >= 3) {
    if (live?.source === 'touchpad') end('dropped')
    pad.down = false
    return
  }
  const down = fingers >= 2
  if (down === pad.down) return
  pad.down = down
  if (live?.source !== 'touchpad') return
  end(down ? 'dropped' : 'lifted')
}
function tabUnder(target: EventTarget | null): { tab: Tab; pane: HTMLElement; at: Element } | null {
  if (!(target instanceof Element) || overlays.depth > 0) return null
  const pane = paneAround(target)
  if (!pane || target.closest('[data-chrome]')) return null
  const tab = workspace.showing(pane.id)
  if (!tab || tab.kind === 'web') return null
  return { tab, pane: pane.box, at: target }
}
function fromTouchpad(event: WheelEvent, streaming: boolean): boolean {
  if (event.deltaMode !== 0 || event.ctrlKey || event.shiftKey || event.altKey || event.metaKey) {
    return false
  }
  const notch = 'wheelDeltaX' in event ? Number(event.wheelDeltaX) : 0
  return streaming || !(notch !== 0 && notch % 120 === 0)
}
const slid = new Slid()
function scrolled(event: Event) {
  if (!(event.target instanceof Element)) return
  slid.heard(event.target, paneAround(event.target)?.id ?? null, event.timeStamp)
}
function scrollsUnder(event: WheelEvent, under: { tab: Tab; pane: HTMLElement; at: Element }) {
  if (event.defaultPrevented) return KEPT
  const ours = live?.tab.id === under.tab.id ? live : null
  if (ours && !ours.swipe.asking) return NEITHER
  if (slid.since(under.tab.paneId, ours?.first ?? event.timeStamp)) return KEPT
  if (event.deltaX === 0) return NEITHER
  return taken(chainOf(under.at, under.pane))
}
function pictured(target: EventTarget | null): Live | null {
  const one = live
  if (one?.tab.kind !== 'web' || one.source !== 'touchpad' || !one.shown) return null
  if (!(target instanceof Element) || overlays.depth > 0 || target.closest('[data-chrome]')) {
    return null
  }
  return paneAround(target)?.id === one.tab.paneId ? one : null
}
function wheeled(event: WheelEvent) {
  if (!swipeChoice.on || !fromTouchpad(event, live !== null)) return
  if (event.deltaX === 0 && event.deltaY === 0) return
  const page = pictured(event.target)
  if (page) {
    heard({
      tab: page.tab,
      source: 'touchpad',
      dx: event.deltaX,
      dy: event.deltaY,
      at: page.at + (event.timeStamp - page.happened),
      happened: event.timeStamp,
      scrolls: page.scrolls,
    })
    return
  }
  const under = tabUnder(event.target)
  if (!under) return
  heard({
    tab: under.tab,
    source: 'touchpad',
    dx: event.deltaX,
    dy: event.deltaY,
    at: event.timeStamp,
    happened: event.timeStamp,
    scrolls: scrollsUnder(event, under),
  })
}
let finger: { tab: Tab; x: number; y: number; scrolls: Record<Side, boolean> } | null = null
function touched(event: TouchEvent) {
  finger = null
  if (live?.source === 'touch') end('dropped')
  const touch = event.touches[0]
  if (!swipeChoice.on || viewport.drawer || penDown() || event.touches.length !== 1 || !touch) return
  const under = tabUnder(event.target)
  if (!under) return
  const room = roomOf(under.pane)
  const fromSide = touch.clientX - room.x <= SIDE || room.x + room.width - touch.clientX <= SIDE
  if (!fromSide) return
  finger = {
    tab: under.tab,
    x: touch.clientX,
    y: touch.clientY,
    scrolls: taken(chainOf(under.at, under.pane)),
  }
}
function gripped(target: EventTarget | null): boolean {
  const kind = target instanceof Element && target.closest<HTMLElement>('[data-gesture]')?.dataset.gesture
  return !!kind && kind !== 'pan' && kind !== 'armed'
}
function moved(event: TouchEvent) {
  const touch = event.touches[0]
  if (!finger || !touch) return
  if (gripped(event.target)) {
    finger = null
    end('dropped')
    return
  }
  if (event.touches.length !== 1) {
    released(event)
    return
  }
  heard({
    tab: finger.tab,
    source: 'touch',
    dx: finger.x - touch.clientX,
    dy: finger.y - touch.clientY,
    at: event.timeStamp,
    happened: event.timeStamp,
    scrolls: finger.scrolls,
  })
  finger.x = touch.clientX
  finger.y = touch.clientY
}
function released(event: TouchEvent) {
  finger = null
  if (live?.source === 'touch') end(event.type === 'touchcancel' ? 'dropped' : 'lifted', event.timeStamp)
}
export interface Said {
  tab: string
  kind: 'wheel' | 'touch' | 'lift'
  dx: number
  dy: number
  at: number
  left: boolean
  right: boolean
}
function readSaid(value: unknown): Said | null {
  if (typeof value !== 'object' || value === null) return null
  const said = value as Record<string, unknown>
  const { tab, kind, dx, dy, at, left, right } = said
  if (typeof tab !== 'string' || (kind !== 'wheel' && kind !== 'touch' && kind !== 'lift')) return null
  if (typeof dx !== 'number' || typeof dy !== 'number' || typeof at !== 'number') return null
  return { tab, kind, dx, dy, at, left: left === true, right: right === true }
}
export function readFingers(value: unknown): number | null {
  if (typeof value !== 'object' || value === null) return null
  const { fingers } = value as Record<string, unknown>
  return typeof fingers === 'number' && Number.isInteger(fingers) && fingers >= 0 ? fingers : null
}
export function pageSaid(said: Said): void {
  if (said.kind === 'lift') {
    if (live?.tab.id === said.tab) end('lifted', said.at)
    return
  }
  const tab = workspace.tabs.find((one) => one.id === said.tab)
  if (tab?.kind !== 'web' || overlays.depth > 0) return
  const zoom = webPages().of(tab.id).zoom || 1
  heard({
    tab,
    source: said.kind === 'touch' ? 'touch' : 'touchpad',
    dx: said.dx * zoom,
    dy: said.dy * zoom,
    at: said.at,
    happened: performance.now(),
    scrolls: { left: said.left, right: said.right },
  })
}
function away() {
  if (document.visibilityState === 'hidden') end('dropped')
  else pass()
}
function unseen() {
  end('dropped')
  gone()
}
export function listen(): () => void {
  const target = document.createElement('div')
  document.body.append(target)
  const arrow = mount(SwipeArrow, { target, props: { unseen } })
  const listening = new AbortController()
  const { signal } = listening
  const early = { capture: true, passive: true, signal }
  window.addEventListener('wheel', wheeled, { passive: true, signal })
  window.addEventListener('scroll', scrolled, early)
  document.addEventListener('visibilitychange', away, { signal })
  window.addEventListener('blur', () => end('dropped'), { signal })
  for (const stir of ['pointerdown', 'pointermove', 'keydown', 'focus']) window.addEventListener(stir, pass, early)
  if (!isMobile) {
    window.addEventListener('touchstart', touched, early)
    window.addEventListener('touchmove', moved, early)
    window.addEventListener('touchend', released, early)
    window.addEventListener('touchcancel', released, early)
  }
  if (isDesktop) {
    const hear = async () => {
      const { hearHere } = await untilLoaded(() => import('../../windows/src/api'))
      const off = await hearHere('orden://web-swipe', (event) => {
        const said = readSaid(event.payload)
        if (said) pageSaid(said)
      })
      const offPad = await hearHere('orden://touchpad', (event) => {
        const fingers = readFingers(event.payload)
        if (fingers !== null) touchpad(fingers)
      })
      const both = () => {
        off()
        offPad()
      }
      if (signal.aborted) both()
      else signal.addEventListener('abort', both)
    }
    hear().catch((error: unknown) => log('warn', `swipes are not heard: ${String(error)}`))
  }
  return () => {
    listening.abort()
    slid.forget()
    unseen()
    wake()
    settling = 0
    pad.known = false
    pad.down = false
    void unmount(arrow)
    target.remove()
  }
}
