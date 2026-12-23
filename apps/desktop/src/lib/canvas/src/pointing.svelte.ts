import type { Canvas, InkPoint } from '@orden/markdown/canvas'
import { Coast, graphPoint, screenPoint } from '../../camera/src/api'
import {
  type Box,
  Contacts,
  hovering,
  inkCarried,
  penFelt,
  type Point,
  rectBetween,
  samplesOf,
  Stylus,
  caught,
} from '../../plane/src/api'
import { menu, withoutPalms } from '../../ui-kit/src/api'
import { run } from './actions'
import { hand, kindOf } from './hand.svelte'
import { InkIndex } from './ink-grid'
import { pens } from './pens.svelte'
import { type Asked, type Effect, type Hit, inkBy, type Input, type Machine, rubReach, start, step } from './pointer'
import { RightPan } from './right-pan'
import { Rubbing } from './rub'
import type { CanvasStore } from './store.svelte'
import { tools } from './tools.svelte'

const HELD = 480
const PEN_GONE = 1_500
const GRACE = 160
const IDLE: ReadonlySet<Effect['do']> = new Set<Effect['do']>(['clear', 'catch'])
interface Spot {
  clientX: number
  clientY: number
}
type Sketch = (base: Canvas) => Canvas
export interface Surface {
  store: CanvasStore
  host: () => HTMLElement | undefined
  paper: () => HTMLElement | undefined
  size: () => { width: number; height: number }
  sheet: () => string | null
  inkBox: () => Box | null
  aspect: () => boolean
  hit: (point: Point, coarse: boolean, over: EventTarget | null) => Hit
  hover: (point: Point | null, coarse: boolean) => void
  sketch: () => Sketch
  aim: () => Point | null
  pan: (dx: number, dy: number) => void
  apply: (effect: Asked, event?: PointerEvent) => void
  menu: (point: Point, buttons: number) => void
  drop: () => void
}
function swallowTheNextClick() {
  const stop = (event: MouseEvent) => {
    event.stopPropagation()
    event.preventDefault()
  }
  window.addEventListener('click', stop, { capture: true, once: true })
  window.setTimeout(() => window.removeEventListener('click', stop, { capture: true }), 900)
}
export class Pointing {
  readonly #on: Surface
  readonly #contacts = new Contacts()
  readonly #stylus = new Stylus(navigator)
  readonly #right = new RightPan()
  readonly #coast: Coast
  #glass: { left: number; top: number } | null = null
  #floating = 0
  #rubs: Rubbing
  #rubbed = $state(0)
  readonly index = new InkIndex()
  machine = $state.raw<Machine>(start())
  at = $state.raw<Point | null>(null)
  arrow: Spot | null = null
  lastPen = false
  touchUpAt = 0
  idleTaps = 0
  readonly gesture = $derived(this.machine.gesture)
  readonly live = $derived(this.gesture?.kind === 'draw' ? { id: 'live', ...this.gesture.stroke } : null)
  readonly ahead = $derived(this.gesture?.kind === 'draw' ? this.gesture.ahead : [])
  readonly lasso = $derived(this.gesture?.kind === 'lasso' ? this.gesture.points : [])
  readonly eraser = $derived.by(() => {
    const { gesture: one, driver } = this.machine
    if (one?.kind !== 'erase') return null
    return { at: one.last, whole: one.whole, reach: rubReach(pens.eraser, one.whole, driver?.kind === 'touch') }
  })
  readonly #erasing = $derived(this.gesture?.kind === 'erase')
  readonly #inking = $derived(
    this.gesture?.kind === 'ink' && this.gesture.to !== this.gesture.from ? this.gesture : null,
  )
  readonly sketch = $derived.by((): Sketch => {
    const one = this.#inking
    if (one) {
      const { picked } = this.#on.store
      return (base) => inkCarried(base, picked, inkBy(one))
    }
    if (!this.#erasing || !this.#rubbed) return (base) => base
    const rubs = this.#rubs
    return (base) => (rubs.touched ? { ...base, ink: rubs.over(base.ink) } : base)
  })
  readonly #rest = $derived(this.machine.driver?.rest)
  readonly #doubted = $derived(this.machine.driver?.doubted ? this.machine.driver.id : null)
  constructor(on: Surface) {
    this.#on = on
    this.#rubs = new Rubbing(this.index)
    this.#coast = new Coast({ camera: () => on.store.camera, pan: on.pan })
    $effect(() => () => {
      this.#coast.stop()
      window.clearTimeout(this.#floating)
      if (this.machine.driver) this.send({ kind: 'cancel', id: this.machine.driver.id })
    })
    $effect(() => {
      if (!this.#rest) return
      const holding = window.setTimeout(() => this.send({ kind: 'held' }), HELD)
      return () => window.clearTimeout(holding)
    })
    $effect(() => {
      const id = this.#doubted
      if (id === null) return
      const ending = window.setTimeout(() => {
        this.#contacts.went(id)
        this.send({ kind: 'cancel', id })
      }, GRACE)
      return () => window.clearTimeout(ending)
    })
    $effect(() => {
      const [host, paper] = [on.host(), on.paper()]
      if (host && paper) return withoutPalms({ host, paper, hold: () => this.#kept(), drop: on.drop })
    })
  }
  #kept() {
    const { store } = this.#on
    const was = { camera: store.camera, picked: store.picked, caught: this.machine.caught }
    return () => {
      store.camera = was.camera
      store.picked = was.picked
      store.keepPicked()
      this.machine = { ...this.machine, caught: was.caught }
    }
  }
  screenAt({ clientX, clientY }: Spot): Point {
    if (!this.#glass) {
      this.#glass = this.#on.host()?.getBoundingClientRect() ?? { left: 0, top: 0 }
      queueMicrotask(() => (this.#glass = null))
    }
    return { x: clientX - this.#glass.left, y: clientY - this.#glass.top }
  }
  planeAt(spot: Spot): Point {
    const { width, height } = this.#on.size()
    const { x, y } = this.screenAt(spot)
    return graphPoint(this.#on.store.camera, width, height, x, y)
  }
  inWindow(point: Point): Point {
    const { width, height } = this.#on.size()
    const rect = this.#on.host()?.getBoundingClientRect()
    const { x, y } = screenPoint(this.#on.store.camera, width, height, point)
    return { x: (rect?.left ?? 0) + x, y: (rect?.top ?? 0) + y }
  }
  send(input: Input, event?: PointerEvent): boolean {
    const on = this.#on
    const { store } = on
    const [sketch, aim] = [on.sketch(), on.aim()]
    if (!this.machine.gesture && input.kind === 'down') tools.used()
    const { scale } = store.camera
    const { box: lassoBox, straighten } = pens.held
    const next = step(this.machine, input, {
      ...{ tool: tools.which, picked: store.picked, editing: store.editing, scale },
      ...{ pen: tools.inkAt(scale), eraser: pens.eraser, lassoBox, straighten },
      ...{
        sheet: on.sheet(),
        inkBox: on.inkBox(),
        aspect: on.aspect(),
        penSeen: hand.penSeen,
        fingerDraws: hand.fingerDraws,
      },
    })
    this.machine = next.machine
    store.holding = this.machine.gesture !== null
    if (input.kind === 'up') this.idleTaps = next.effects.every((one) => IDLE.has(one.do)) ? this.idleTaps + 1 : 0
    for (const effect of next.effects) {
      this.#apply(effect.do === 'pull' && aim ? { ...effect, to: aim } : effect, sketch, event)
    }
    if (this.machine.caught && !store.picked.length) this.machine = { ...this.machine, caught: false }
    return this.machine.gesture !== null || next.effects.some((one) => one.do !== 'leave')
  }
  #apply(effect: Effect, sketch: Sketch, event?: PointerEvent) {
    const { store, pan, apply, menu: show } = this.#on
    switch (effect.do) {
      case 'pick':
        if (effect.ids.length === 1 && effect.ids[0]) store.pick(effect.ids[0], effect.adding)
        else store.pickAll(effect.ids, effect.adding)
        break
      case 'band':
        store.pickAll([...effect.was, ...caught(store.canvas.nodes, rectBetween(effect.from, effect.to))])
        break
      case 'clear':
        store.clearPicked()
        break
      case 'leave':
        if (store.editing !== null) store.editing = null
        break
      case 'edit':
        if (!store.readOnly) run.writeAt(store, effect.id, this.inWindow(effect.at))
        break
      case 'write':
        store.edit(sketch)
        break
      case 'stroke':
        run.stroke(store, effect.stroke)
        break
      case 'rub':
        if (effect.first) this.#rubs = new Rubbing(this.index)
        if (store.readOnly) break
        if (this.#rubs.rub(store.canvas.ink, effect.ats, effect.reach, effect.whole) || effect.first) this.#rubbed++
        break
      case 'catch':
        run.lasso(store, effect.lasso, pens.held.partly, effect.cards ?? false)
        break
      case 'unmenu':
        menu.hide()
        break
      case 'pan':
        pan(effect.dx, effect.dy)
        break
      case 'menu':
        swallowTheNextClick()
        show(effect.at, 0)
        break
      case 'connect':
      case 'reconnect':
      case 'pull':
      case 'place':
      case 'zoom':
      case 'turn':
      case 'follow':
      case 'page':
      case 'choose':
      case 'chosen':
        apply(effect, event)
    }
  }
  gone(hand = false) {
    if (hand) this.at = null
    this.arrow = null
    window.clearTimeout(this.#floating)
    if (!this.machine.gesture) this.#on.hover(null, false)
  }
  #floats() {
    window.clearTimeout(this.#floating)
    this.#floating = window.setTimeout(() => this.gone(), PEN_GONE)
  }
  halt() {
    this.#coast.stop()
  }
  ownsMenu(event: MouseEvent): boolean {
    return this.#right.ownsMenu(event.timeStamp)
  }
  #capture(id: number) {
    try {
      this.#on.host()?.setPointerCapture(id)
    } catch {
      // Nothing to do and nothing to say: the events keep coming, they are simply
      // not promised to this element.
    }
  }
  #free(id: number) {
    const host = this.#on.host()
    if (host?.hasPointerCapture(id)) host.releasePointerCapture(id)
  }
  #sample(event: PointerEvent, began: number): InkPoint {
    const t = Math.max(0, Math.round(event.timeStamp - began))
    return { ...this.planeAt(event), ...penFelt(event, this.#stylus), t }
  }
  readonly down = (event: PointerEvent): boolean => {
    const { pointerId: id, timeStamp: time, clientX, clientY } = event
    const { kind, asks } = kindOf(event)
    const pen = kind === 'pen'
    this.#stylus.saw(event)
    if (this.#contacts.echo(event)) return false
    const stills = this.#coast.stop()
    this.lastPen = pen
    if (event.button === 2 && !pen) {
      if (this.#right.down(event)) this.#capture(id)
      return false
    }
    const at = this.planeAt(event)
    this.arrow = { clientX, clientY }
    this.#contacts.came(id, { pen, asks })
    if (pen) hand.sawPen()
    const answered = this.send({
      ...{ kind: 'down', id, pointer: kind, at, screen: this.screenAt(event), time, asks, button: event.button },
      ...{ shift: event.shiftKey, adds: event.ctrlKey || event.metaKey, alt: event.altKey, stills },
      ...{ sample: this.#sample(event, time), hit: this.#on.hit(at, kind === 'touch', event.target) },
    })
    if (this.machine.driver?.id === id) this.#capture(id)
    else if (!this.machine.driver) this.#contacts.went(id)
    return answered
  }
  #repairPen(event: PointerEvent, at: Point) {
    const { pointerId: id, timeStamp: time } = event
    const now = kindOf(event)
    const turned = this.#contacts.turned(id, { pen: now.kind === 'pen', asks: now.asks })
    if (!turned) return
    this.lastPen = true
    if (turned.first) hand.sawPen()
    const { asks } = turned
    const hit = this.#on.hit(at, false, null)
    this.send({ kind: 'penned', id, at, time, asks, sample: this.#sample(event, time), hit })
  }
  readonly move = (event: PointerEvent) => {
    const { pointerId: id, clientX, clientY } = event
    this.#stylus.saw(event)
    if (this.#right.holds(event)) {
      const by = this.#right.move(event)
      if (by) this.#on.pan(by.dx, by.dy)
      return
    }
    const mine = this.machine.driver?.id === id
    if (hovering(event) && mine && this.#contacts.has(id)) {
      this.up(event)
      return
    }
    if (hovering(event)) this.#free(id)
    const afloat = hovering(event) || !this.#contacts.has(id)
    const at = this.planeAt(event)
    this.arrow = { clientX, clientY }
    this.at = at
    const { kind } = kindOf(event)
    this.lastPen = kind === 'pen'
    const { driver, gesture } = this.machine
    const began = !afloat && driver?.id === id && gesture?.kind === 'draw' ? driver.since : null
    const sampled = (events: PointerEvent[]) => (began === null ? [] : events.map((one) => this.#sample(one, began)))
    const samples = sampled(samplesOf(event))
    if (!afloat) this.#repairPen(event, at)
    else if (kind === 'pen') this.#floats()
    if (!this.machine.gesture) this.#on.hover(at, kind === 'touch')
    const guessed = sampled(typeof event.getPredictedEvents === 'function' ? event.getPredictedEvents() : [])
    this.send({ kind: 'move', id, at, screen: this.screenAt(event), samples, guessed })
    if (this.machine.gesture?.kind === 'pan' && mine && kind !== 'mouse') {
      this.#coast.track(id, clientX, clientY, event.timeStamp)
    }
  }
  readonly up = (event: PointerEvent) => {
    const { pointerId: id, pointerType } = event
    const lifted = this.#right.up(event)
    this.#free(id)
    const at = this.planeAt(event)
    if (lifted) {
      if (lifted === 'menu') this.#on.menu(at, event.buttons)
      return
    }
    if (pointerType === 'touch') this.touchUpAt = performance.now()
    this.#contacts.went(id)
    const hit = this.#on.hit(at, pointerType === 'touch', null)
    const lift = event.type === 'pointerup' ? at : null
    this.send({ kind: 'up', id, at, screen: this.screenAt(event), hit, lift }, event)
    if (this.machine.gesture === null) this.#coast.release(id, event.timeStamp)
    else this.#coast.forget()
    if (pointerType === 'touch') this.gone()
    else if (pointerType === 'pen') this.#floats()
  }
  readonly cancel = ({ pointerId: id }: PointerEvent) => {
    this.#right.cancel(id)
    this.send({ kind: 'doubt', id })
    if (this.#doubted === id) return
    this.#contacts.went(id)
    this.#coast.forget()
    this.gone()
  }
}
