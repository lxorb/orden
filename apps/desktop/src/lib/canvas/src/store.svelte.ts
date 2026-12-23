import { type Camera, clampScale, CLOSEST, framingBox, turnOf, zoomed, zoomGlide } from '../../camera/src/api'
import { eachAlone, owes } from '../../parting/src/api'
import {
  type Canvas,
  canvasRuns,
  emptyCanvas,
  printStrokes,
  readCanvas,
  takeParsed,
  writeCanvas,
} from '@orden/markdown/canvas'
import { merged, weighs } from '@orden/markdown/canvas-merge'
import { stamped, stampedArrival } from '@orden/markdown/canvas-stamp'
import { changesBetween, type Written, written } from './written'
import {
  grownWithWords,
  idSet,
  pickedBox,
  planeBox,
  removed,
  type TextNode,
  withNode,
  withText,
} from '../../plane/src/api'
import { type KeptView, viewKept, viewOf } from './place'
import { afterQuiet, idle, stillness } from '../../platform/src/api'
import { CanvasHistory } from './history'
import type { Hand, PlaneSurface, Reachable, SharedPlane } from '@orden/markdown/plane'
import type { NoteDoc, Tab } from '../../documents/src/api'

const PADDING = 48
const WRITE_DELAY = 1_200
const WRITE_AT_MOST = 10_000
const LATE_DELAY = 50
const PRINTED_AT_ONCE = 10_000
const FEW_PICKED = 16
const writingOf = (id: string): string => `writing:${id}`
export interface Sighted {
  x: number
  y: number
  width: number
  height: number
}
export class CanvasStore implements PlaneSurface {
  canvas = $state.raw<Canvas>(emptyCanvas())
  picked = $state.raw<string[]>([])
  readonly pickedSet = $derived(idSet(this.picked))
  #editing = $state<string | null>(null)
  get editing(): string | null {
    return this.#editing
  }
  set editing(id: string | null) {
    const next = this.readOnly ? null : id
    const was = this.#editing
    if (next === was) return
    this.caret = null
    this.#editing = next
    if (was !== null) this.left(was)
  }
  heightOf: ((node: TextNode) => number) | null = null
  private placed: string | null = null
  place(node: TextNode) {
    this.editing = null
    this.edit((canvas) => withNode(canvas, node), writingOf(node.id))
    this.pick(node.id)
    this.editing = node.id
    this.placed = node.id
  }
  write(id: string, text: string) {
    this.edit((canvas) => withText(canvas, id, text), writingOf(id))
  }
  private left(id: string) {
    const placed = this.placed === id
    this.placed = null
    const node = this.canvas.nodes.find((one) => one.id === id)
    const blank = node?.type === 'text' && node.bare && !node.text.trim()
    if (blank && !(placed && this.takeBack(writingOf(id)))) {
      this.edit((canvas) => removed(canvas, [id]), writingOf(id))
    }
    this.during = null
  }
  caret = $state.raw<{ id: string; x: number; y: number } | null>(null)
  #shared = $state.raw<SharedPlane | null>(null)
  get shared(): SharedPlane | null {
    return this.#shared
  }
  set shared(next: SharedPlane | null) {
    if (next === this.#shared) return
    this.#shared = next
    this.during = null
    this.reachable = { undo: false, redo: false }
    this.history.clear()
    this.stackChanged()
  }
  hands = $state.raw<readonly Hand[]>([])
  private reachable = $state.raw<Reachable>({ undo: false, redo: false })
  private local = $state.raw<Reachable>({ undo: false, redo: false })
  readOnly = $state(false)
  readonly tab: Tab
  readonly note: NoteDoc
  private readonly history: CanvasHistory
  private at = -1
  #holding = false
  #late = false
  set holding(on: boolean) {
    const lifted = this.#holding && !on
    this.#holding = on
    if (lifted && this.#late) this.writing()
  }
  private readonly writing = afterQuiet(
    () => {
      this.#late = this.#holding
      if (!this.#late) this.commit()
    },
    () => (this.#late ? LATE_DELAY : WRITE_DELAY),
    WRITE_AT_MOST,
  )
  private during: string | null = null
  private wrote: Written | null = null
  private opened: { canvas: Canvas; revision: number } | null = null
  protected readonly restored: KeptView | null
  constructor(tab: Tab) {
    this.tab = tab
    this.note = tab.note
    this.read()
    const left = LEFT.get(tab)
    this.history = left?.note === this.note && left.revision === this.at ? left.history : new CanvasHistory()
    this.stackChanged()
    this.restored = tab.camera === undefined ? viewOf(tab.path) : null
    const kept = this.restored
    if (kept) this.tab.camera = { x: kept.x, y: kept.y, scale: kept.scale }
    drawn.add(this.mine)
  }
  private readonly mine = new WeakRef(this)
  static drawing(note: NoteDoc, tabs: readonly Tab[]): CanvasStore | null {
    for (const held of drawn) {
      const store = held.deref()
      if (store?.note === note && tabs.includes(store.tab)) return store
    }
    return null
  }
  protected parse(text: string): Canvas {
    return takeParsed(text) ?? readCanvas(text)
  }
  protected runs(canvas: Canvas): string[][] {
    return canvasRuns(canvas)
  }
  get path(): string | null {
    return this.note.path
  }
  get camera(): Camera {
    return this.tab.camera ?? { x: 0, y: 0, scale: 1 }
  }
  set camera(next: Camera) {
    this.tab.camera = { ...next, scale: clampScale(next.scale, this.closest) }
  }
  protected get closest(): number {
    return CLOSEST
  }
  private readonly zoomer = zoomGlide<Sighted>({
    scale: () => this.camera.scale,
    zoom: (at, by) => this.zoomNow(at, by),
    limit: (scale) => clampScale(scale, this.closest),
    still: stillness,
  })
  zoomToward(at: Sighted, by: number, ease?: number) {
    this.zoomer.toward(at, by, ease)
  }
  zoomGoal(): number {
    return this.zoomer.goal()
  }
  stillZoom() {
    this.zoomer.stop()
  }
  protected zoomNow(at: Sighted, by: number) {
    this.camera = zoomed(this.camera, at.width, at.height, at.x, at.y, by, this.closest)
  }
  protected get keptView(): KeptView {
    return this.camera
  }
  get framed(): boolean {
    return this.tab.camera !== undefined
  }
  get canUndo(): boolean {
    return this.shared ? this.reachable.undo : this.local.undo
  }
  get canRedo(): boolean {
    return this.shared ? this.reachable.redo : this.local.redo
  }
  get box() {
    return pickedBox(this.canvas, this.picked)
  }
  static change(note: NoteDoc, tabs: readonly Tab[], change: (canvas: Canvas) => Canvas, aside = false): boolean {
    const store = CanvasStore.drawing(note, tabs)
    if (store) return aside ? store.relinked(change) : store.edit(change)
    note.flush()
    const before = readCanvas(note.text)
    const after = change(before)
    if (after !== before) note.replace(writeCanvas(stamped(before, after, Date.now())))
    return after !== before
  }
  protected fitting(canvas: Canvas): Canvas {
    return canvas
  }
  private put<T extends { canvas: Canvas }>(change: (canvas: Canvas) => T): { made: T; before: Canvas } | null {
    if (this.readOnly) return null
    this.follow()
    const before = this.canvas
    const made = change(before)
    if (made.canvas !== before) {
      const grown = this.heightOf ? grownWithWords(before, made.canvas, this.heightOf) : made.canvas
      this.canvas = stamped(before, this.fitting(grown), Date.now())
      this.keepPicked()
    }
    return { made, before }
  }
  make<T extends { canvas: Canvas }>(change: (canvas: Canvas) => T, run?: string): T | null {
    const done = this.put(change)
    this.step(done?.before, run)
    return done?.made ?? null
  }
  edit(change: (canvas: Canvas) => Canvas, run?: string): boolean {
    return this.step(this.put((canvas) => ({ canvas: change(canvas) }))?.before, run)
  }
  private step(before = this.canvas, run?: string): boolean {
    if (before === this.canvas) return false
    const carrying = run !== undefined && run === this.during
    this.during = run ?? null
    if (this.shared) this.shared.push(before, this.canvas, carrying ? 'more' : 'step')
    else if (!carrying) {
      this.history.record(before)
      this.stackChanged()
    }
    this.writing()
    return true
  }
  relinked(change: (canvas: Canvas) => Canvas): boolean {
    const before = this.put((canvas) => ({ canvas: change(canvas) }))?.before ?? this.canvas
    if (before === this.canvas) return false
    this.history.carry(before, this.canvas)
    this.shared?.push(before, this.canvas, 'aside')
    this.writing()
    this.writing.flush()
    return true
  }
  private back(to: Canvas) {
    this.stackChanged()
    this.canvas = stamped(this.canvas, to, Date.now())
    this.keepPicked()
    this.writing()
  }
  takeBack(run: string): boolean {
    if (this.readOnly || this.during !== run) return false
    this.during = null
    if (this.shared) return this.shared.undo()
    const before = this.history.drop()
    if (before) this.back(before)
    return before !== null
  }
  undo() {
    this.during = null
    if (this.readOnly) return
    if (this.shared) {
      this.shared.undo()
      return
    }
    const before = this.history.undo(this.canvas)
    if (before) this.back(before)
  }
  redo() {
    this.during = null
    if (this.readOnly) return
    if (this.shared) {
      this.shared.redo()
      return
    }
    const after = this.history.redo(this.canvas)
    if (after) this.back(after)
  }
  arrived(canvas: Canvas) {
    this.canvas = {
      ...canvas,
      icon: this.canvas.icon ?? null,
      iconColor: this.canvas.iconColor ?? null,
    }
    this.keepPicked()
    this.writing()
  }
  handsAre(hands: readonly Hand[]) {
    this.hands = hands
  }
  historyIs(reachable: Reachable) {
    this.reachable = reachable
  }
  private stackChanged() {
    this.local = { undo: this.history.canUndo, redo: this.history.canRedo }
  }
  gone() {
    this.editing = null
    this.part()
    drawn.delete(this.mine)
  }
  part() {
    this.holding = false
    this.writing.flush()
    LEFT.set(this.tab, { note: this.note, revision: this.at, history: this.history })
    if (this.framed) viewKept(this.tab.path, this.keptView)
  }
  follow(): boolean {
    if (this.note.revision === this.at) return false
    const arrived = this.parse(this.note.text)
    if (this.note.restoredAt === this.note.revision) {
      this.at = this.note.revision
      this.edit(() => arrived)
      return true
    }
    const ours = this.canvas
    const mine = this.shared !== null || this.history.canUndo || this.note.dirty || this.canvas !== this.opened?.canvas
    this.at = this.note.revision
    if (!mine) {
      this.history.carry(ours, arrived)
      this.canvas = arrived
      this.keepPicked()
      this.opened = { canvas: arrived, revision: this.at }
      void this.warm()
      return true
    }
    const together = weighs(arrived) ? this.with(arrived) : ours
    this.history.carry(ours, together)
    this.canvas = together
    this.keepPicked()
    this.shared?.push(ours, together, 'aside')
    this.commit()
    return true
  }
  private with(arrived: Canvas): Canvas {
    const was = this.opened ? this.parse(written(this.runs(this.opened.canvas)).text) : arrived
    const together: Canvas = {
      ...merged(this.canvas, stampedArrival(was, arrived).canvas),
      icon: arrived.icon ?? null,
      iconColor: arrived.iconColor ?? null,
      ...(arrived.extras ? { extras: arrived.extras } : {}),
    }
    if (!arrived.extras) delete together.extras
    return together
  }
  protected read() {
    this.canvas = this.parse(this.note.text)
    this.at = this.note.revision
    this.keepPicked()
    this.opened = { canvas: this.canvas, revision: this.at }
    void this.warm()
  }
  private async warm() {
    const ink = this.canvas.ink
    let from = 0
    while (from < ink.length) {
      await idle()
      let points = 0
      let to = from
      while (to < ink.length && points < PRINTED_AT_ONCE) {
        points += ink[to]?.points.length ?? 0
        to++
      }
      printStrokes(ink.slice(from, to))
      from = to
    }
    await idle()
    if (this.wrote?.text !== this.note.text) this.wrote = this.asRead() ?? this.wrote
  }
  private asRead(): Written | null {
    const opened = this.opened
    if (opened?.revision !== this.note.revision) return null
    const read = written(this.runs(opened.canvas))
    return read.text === this.note.text ? read : null
  }
  protected commit() {
    if (this.follow()) return
    this.writing.cancel()
    const next = written(this.runs(this.canvas))
    const text = next.text
    const last = this.wrote?.text === this.note.text ? this.wrote : this.asRead()
    const changes = last ? changesBetween(last, next.runs) : null
    this.wrote = next
    if (changes && last) {
      if (changes.length) this.note.replace(text, true, { from: last.text, changes })
    } else if (text !== this.note.text) {
      this.note.replace(text)
    }
    this.at = this.note.revision
    this.opened = { canvas: this.canvas, revision: this.at }
  }
  keepPicked() {
    if (!this.picked.length && this.editing === null) return
    const held = this.holds()
    const kept = this.picked.filter(held)
    if (kept.length !== this.picked.length) this.picked = kept
    if (this.editing !== null && !held(this.editing)) this.editing = null
  }
  private holds(): (id: string) => boolean {
    const { nodes, edges, ink } = this.canvas
    if (this.picked.length <= FEW_PICKED) {
      return (id) =>
        nodes.some((node) => node.id === id && !node.locked) ||
        edges.some((edge) => edge.id === id) ||
        ink.some((stroke) => stroke.id === id)
    }
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- read within this call and thrown away; nothing renders from it
    const all = new Set([
      ...nodes.filter((node) => !node.locked).map((node) => node.id),
      ...edges.map((edge) => edge.id),
      ...ink.map((stroke) => stroke.id),
    ])
    return (id) => all.has(id)
  }
  isPicked(id: string): boolean {
    return this.pickedSet.has(id)
  }
  pick(id: string, adding = false) {
    if (this.lockedIds().has(id)) return
    if (!adding) {
      if (this.picked.length !== 1 || this.picked[0] !== id) this.picked = [id]
      return
    }
    this.picked = this.isPicked(id) ? this.picked.filter((one) => one !== id) : [...this.picked, id]
  }
  pickAll(ids: readonly string[], adding = false) {
    const wanted = adding ? [...this.picked, ...ids] : ids
    const seen = this.lockedIds()
    const next = wanted.filter((id) => {
      if (seen.has(id)) return false
      seen.add(id)
      return true
    })
    if (next.length === this.picked.length && next.every((id, at) => this.picked[at] === id)) return
    this.picked = next
  }
  private lockedIds(): Set<string> {
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- read within one call and thrown away; nothing renders from it
    return new Set(this.canvas.nodes.filter((node) => node.locked).map((node) => node.id))
  }
  clearPicked() {
    if (this.picked.length) this.picked = []
  }
  fit(width: number, height: number) {
    this.stillZoom()
    const box = planeBox(this.canvas)
    if (box) this.camera = this.framingTurned(box, width, height)
  }
  private endsOfEdges(ids: readonly string[]): string[] {
    const wanted = idSet(ids)
    return this.canvas.edges.filter((edge) => wanted.has(edge.id)).flatMap((edge) => [edge.fromNode, edge.toNode])
  }
  private framingTurned(
    box: { x: number; y: number; width: number; height: number },
    width: number,
    height: number,
  ): Camera {
    const turn = turnOf(this.camera)
    if (!turn) return framingBox(box, width, height, PADDING)
    const cos = Math.abs(Math.cos(turn))
    const sin = Math.abs(Math.sin(turn))
    const across = box.width * cos + box.height * sin
    const down = box.width * sin + box.height * cos
    const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
    const framed = framingBox(
      { x: middle.x - across / 2, y: middle.y - down / 2, width: across, height: down },
      width,
      height,
      PADDING,
    )
    return { ...framed, turn }
  }
  frame(width: number, height: number) {
    this.frameOver(this.picked, width, height)
  }
  frameOver(ids: readonly string[], width: number, height: number) {
    this.stillZoom()
    const box = pickedBox(this.canvas, ids) ?? pickedBox(this.canvas, this.endsOfEdges(ids))
    if (box) this.camera = this.framingTurned(box, width, height)
    else this.fit(width, height)
  }
}
// eslint-disable-next-line svelte/prefer-svelte-reactivity -- nothing renders from it; see above
const drawn = new Set<WeakRef<CanvasStore>>()
const LEFT = new WeakMap<Tab, { note: NoteDoc; revision: number; history: CanvasHistory }>()
owes('words', () =>
  eachAlone(drawn, (held) => {
    const store = held.deref()
    if (store) store.part()
    else drawn.delete(held)
  }),
)
