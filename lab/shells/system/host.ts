import type { Host, HostEvent, Info, Key, PageId, WindowId } from '../../ui/host.ts'

type Corner = 'borderTopLeftRadius' | 'borderTopRightRadius' | 'borderBottomRightRadius' | 'borderBottomLeftRadius'

interface Slot {
  id: PageId
  x: number
  y: number
  w: number
  h: number
  scale: number
  clip: [number, number, number, number]
  radii: number[]
  opacity: number
}

type FromShell =
  | { t: 'event'; event: HostEvent }
  | { t: 'probe'; seq: number; x: number; y: number }
  | { t: 'reply'; seq: number; value: unknown }
  | { t: 'again' }

interface Bridge {
  chrome?: { webview?: { postMessage(m: unknown): void; addEventListener(t: 'message', f: (e: { data: FromShell }) => void): void } }
  webkit?: { messageHandlers: { lab: { postMessage(m: string): void } } }
  labHear?: (m: FromShell) => void
}

const bridge = window as unknown as Bridge
const webview = bridge.chrome?.webview

function tell(message: object): void {
  if (webview) webview.postMessage(message)
  else bridge.webkit?.messageHandlers.lab.postMessage(JSON.stringify(message))
}

const corners: Corner[] = ['borderTopLeftRadius', 'borderTopRightRadius', 'borderBottomRightRadius', 'borderBottomLeftRadius']
const slots = new Map<PageId, HTMLElement>()
const waiting = new Map<number, (value: never) => void>()
let asked = 0
let hear: (event: HostEvent) => void = () => {}

function ask<T>(message: object): Promise<T> {
  const seq = ++asked
  return new Promise<T>((done) => {
    waiting.set(seq, done as (value: never) => void)
    tell({ ...message, seq })
  })
}

function measure(id: PageId, element: HTMLElement): Slot | null {
  const box = element.getBoundingClientRect()
  const [w, h] = [element.clientWidth, element.clientHeight]
  if (!element.isConnected || !w || !h || !element.checkVisibility({ visibilityProperty: true })) return null
  const scale = box.width / element.offsetWidth
  let clip: [number, number, number, number] = [box.left, box.top, box.right, box.bottom]
  let radii = [0, 0, 0, 0]
  let opacity = 1
  for (let at: HTMLElement | null = element; at; at = at.parentElement) {
    const style = getComputedStyle(at)
    opacity *= Number(style.opacity)
    if (at !== element && style.overflowX === 'visible' && style.overflowY === 'visible') continue
    const b = at.getBoundingClientRect()
    const s = at.offsetWidth ? b.width / at.offsetWidth : 1
    const inner: typeof clip = [b.left + at.clientLeft * s, b.top + at.clientTop * s, b.left + (at.clientLeft + at.clientWidth) * s, b.top + (at.clientTop + at.clientHeight) * s]
    const next: typeof clip = [Math.max(clip[0], inner[0]), Math.max(clip[1], inner[1]), Math.min(clip[2], inner[2]), Math.min(clip[3], inner[3])]
    const edge = (i: number): boolean => Math.abs(next[i]! - inner[i]!) < 0.5
    const meets = [edge(0) && edge(1), edge(2) && edge(1), edge(2) && edge(3), edge(0) && edge(3)]
    radii = radii.map((old, i) => (meets[i] ? Math.max(old, (parseFloat(style[corners[i]!]) - at.clientLeft) * s || 0) : old))
    clip = next
  }
  if (clip[2] <= clip[0] || clip[3] <= clip[1] || opacity <= 0) return null
  return { id, x: box.left, y: box.top, w, h, scale, clip, radii, opacity }
}

let said = ''
let quiet = 0
let running = false
const pulse = document.createElement('div')
pulse.style.cssText = 'position:fixed;left:0;top:0;height:0;width:0;visibility:hidden;pointer-events:none'
const afterLayout = new ResizeObserver(() => {
  if (shapes() !== shaped) paint()
  const list: Slot[] = []
  for (const [id, element] of slots) {
    const slot = measure(id, element)
    if (slot) list.push(slot)
  }
  const now = JSON.stringify(list)
  quiet = now === said ? quiet + 1 : 0
  if (now !== said) tell({ t: 'layout', slots: list, dpr: devicePixelRatio, at: performance.timeOrigin + performance.now() })
  said = now
  running = quiet < 4 || document.getAnimations().some((a) => a.playState === 'running')
  if (running) requestAnimationFrame(beat)
  else tell({ t: 'still' })
})

function beat(): void {
  pulse.style.width = pulse.style.width === '1px' ? '2px' : '1px'
}

function wake(): void {
  quiet = 0
  if (running) return
  running = true
  requestAnimationFrame(beat)
}

const painted = new Map<HTMLElement, HTMLElement | null>()
let shaped = ''

function insets(outer: HTMLElement, inner: HTMLElement): [number, number, number, number] {
  let [x, y] = [0, 0]
  for (let at: HTMLElement | null = inner; at && at !== outer; at = at.offsetParent as HTMLElement | null) {
    x += at.offsetLeft
    y += at.offsetTop
  }
  return [y, outer.offsetWidth - x - inner.offsetWidth, outer.offsetHeight - y - inner.offsetHeight, x]
}

function open(slot: HTMLElement): void {
  for (let at: HTMLElement | null = slot; at; at = at.parentElement) {
    const whole = at === slot || at === document.body || at === document.documentElement
    if (!painted.has(at)) painted.set(at, whole ? null : slot)
  }
  paint()
}

function shapes(): string {
  return [...painted].map(([at, slot]) => slot && insets(at, slot).join()).join(' ')
}

function paint(): void {
  shaped = shapes()
  for (const at of painted.keys()) at.style.removeProperty('background')
  const colours = [...painted.keys()].map((at) => getComputedStyle(at).backgroundColor)
  tell({ t: 'base', color: getComputedStyle(document.body).backgroundColor })
  ;[...painted].forEach(([at, slot], i) => {
    if (!at.isConnected) return void painted.delete(at)
    const edges = slot && insets(at, slot)
    const colour = `linear-gradient(${colours[i]}, ${colours[i]})`
    const strips = edges && [`0 0 / 100% ${edges[0]}px`, `100% 0 / ${edges[1]}px 100%`, `0 100% / 100% ${edges[2]}px`, `0 0 / ${edges[3]}px 100%`]
    at.style.setProperty('background', strips ? strips.map((one) => `${colour} ${one} no-repeat`).join() : 'transparent', 'important')
  })
}

function follow(): void {
  paint()
  new MutationObserver(paint).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', paint)
  const focus = HTMLElement.prototype.focus
  HTMLElement.prototype.focus = function (this: HTMLElement, options?: FocusOptions) {
    tell({ t: 'uiFocus' })
    focus.call(this, options)
  }
  document.documentElement.append(pulse)
  afterLayout.observe(pulse)
  new MutationObserver((list) => {
    if (list.some((m) => m.type === 'attributes' && m.attributeName !== 'style' && painted.has(m.target as HTMLElement))) paint()
    if (list.some((m) => m.target !== pulse)) wake()
  }).observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true })
  for (const name of ['scroll', 'transitionrun', 'animationstart', 'load']) document.addEventListener(name, wake, true)
  addEventListener('resize', wake)
}

function under(x: number, y: number): PageId | null {
  const at = document.elementFromPoint(x, y)
  if (at) for (const [id, element] of slots) if (element.contains(at)) return id
  return null
}

function take(message: FromShell): void {
  if (message.t === 'event') {
    if (message.event.on === 'depart') slots.delete(message.event.id)
    wake()
    hear(message.event)
  } else if (message.t === 'probe') tell({ t: 'over', seq: message.seq, id: under(message.x, message.y) })
  else if (message.t === 'again') {
    said = ''
    wake()
  } else {
    waiting.get(message.seq)?.(message.value as never)
    waiting.delete(message.seq)
  }
}

if (webview) webview.addEventListener('message', (e) => take(e.data))
else bridge.labHear = take

export const lab = { tell, ask }

export const host: Host = {
  start(listen) {
    hear = listen
    follow()
    return ask<Info>({ t: 'start' })
  },
  create: (id, url, profile) => tell({ t: 'create', id, url, profile }),
  mount(id, element) {
    slots.set(id, element)
    open(element)
    wake()
  },
  close(id) {
    slots.delete(id)
    tell({ t: 'close', id })
    wake()
  },
  act: (id, act) => tell({ t: 'act', id, act }),
  answer: (what, yes, value) => tell({ t: 'answer', ask: what, yes, value }),
  claim: (keys: Key[]) => tell({ t: 'claim', keys }),
  toWindow: (id, window: WindowId | null) => ask<boolean>({ t: 'toWindow', id, window }),
  newWindow: () => tell({ t: 'newWindow' }),
  fullWindow: (full) => tell({ t: 'fullWindow', full }),
  windows: () => ask({ t: 'windows' }),
  stats: () => ask({ t: 'stats' }),
}
