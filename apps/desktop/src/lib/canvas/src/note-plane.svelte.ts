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
import { mergedOver, weighs } from '@orden/markdown/canvas-merge'
import { begunFrom, stamped, type Texts } from '@orden/markdown/canvas-stamp'
import { mergedOn } from '@orden/sync-core'
import { changesBetween, type Written, written } from './written'
import { grownWithWords } from '../../plane/src/api'
import { idle } from '../../platform/src/api'
import { carried, KEPT, NO_WAYS, recorded, walked } from './history'
import type { CanvasStore } from './store.svelte'
import type { Hand, PlaneSurface, Reachable, SharedPlane } from '@orden/markdown/plane'
import type { NoteDoc } from '../../documents/src/api'

const PRINTED_AT_ONCE = 10_000
export interface PlaneKind {
  parse: (text: string) => Canvas
  runs: (canvas: Canvas) => string[][]
  fitting: (canvas: Canvas) => Canvas
}
export const CANVAS: PlaneKind = {
  parse: (text) => takeParsed(text) ?? readCanvas(text),
  runs: canvasRuns,
  fitting: (canvas) => canvas,
}
export class NotePlane implements PlaneSurface {
  #canvas = $state.raw(emptyCanvas())
  get canvas(): Canvas {
    return this.#canvas
  }
  hands = $state.raw<readonly Hand[]>([])
  readOnly = $state(false)
  private reachable = $state.raw<Reachable>({ undo: false, redo: false })
  private ways = $state.raw(NO_WAYS)
  private during: string | null = null
  private at: number
  private held: Texts
  private said: Written | null = null
  constructor(
    readonly note: NoteDoc,
    private readonly kind: PlaneKind,
  ) {
    this.#canvas = kind.parse(note.text)
    this.held = [this.canvas]
    this.at = note.revision
    void this.warm()
  }
  static of(note: NoteDoc, kind: PlaneKind): NotePlane {
    const plane = planes.get(note) ?? new NotePlane(note, kind)
    planes.set(note, plane)
    return plane
  }
  static shown(note: NoteDoc): NotePlane | null {
    const plane = planes.get(note)
    return plane?.views.length ? plane : null
  }
  static change(note: NoteDoc, change: (canvas: Canvas) => Canvas, aside = false): boolean {
    const plane = NotePlane.shown(note)
    if (plane) return plane.edit(change, undefined, aside)
    const before = readCanvas(note.text)
    const after = stamped(before, change(before), Date.now())
    if (after !== before) note.replace(writeCanvas(after))
    return after !== before
  }
  get views(): readonly CanvasStore[] {
    return views.filter((view) => view.plane === this)
  }
  came(view: CanvasStore) {
    this.follow()
    views = [...views, view]
  }
  went(view: CanvasStore) {
    views = views.filter((one) => one !== view)
    if (this.views.length) return
    this.said = null
    if (!this.canUndo && !this.canRedo) planes.delete(this.note)
  }
  #shared = $state.raw<SharedPlane | null>(null)
  get shared(): SharedPlane | null {
    return this.#shared
  }
  set shared(next: SharedPlane | null) {
    if (next === this.#shared) return
    this.#shared = next
    this.during = null
    this.reachable = { undo: false, redo: false }
    this.ways = NO_WAYS
    if (next) this.commit()
  }
  private readonly commit = () => {
    if (this.follow()) return
    const [last, next] = [this.based(), written(this.kind.runs(this.canvas))]
    const changes = last.text === this.note.text ? changesBetween(last, next.runs) : null
    if (changes?.length) this.note.replace(next.text, true, { from: last.text, changes })
    else if (next.text !== this.note.text) this.note.replace(next.text)
    this.held = [this.canvas, ...this.held.slice(0, KEPT), ...this.held.slice(KEPT).slice(-1)]
    this.said = next
    this.at = this.note.revision
  }
  get canUndo(): boolean {
    return this.shared ? this.reachable.undo : this.ways.undo.length > 0
  }
  get canRedo(): boolean {
    return this.shared ? this.reachable.redo : this.ways.redo.length > 0
  }
  private show(canvas: Canvas) {
    this.#canvas = canvas
    for (const view of this.views) view.keepPicked()
  }
  make<T extends { canvas: Canvas }>(change: (canvas: Canvas) => T, run?: string, aside = false): T | null {
    if (this.readOnly) return null
    this.follow()
    const before = this.canvas
    const made = change(before)
    if (made.canvas === before) return made
    const heightOf = this.views.find((view) => view.heightOf)?.heightOf
    const grown = heightOf ? grownWithWords(before, made.canvas, heightOf) : made.canvas
    this.show(stamped(before, this.kind.fitting(grown), Date.now()))
    if (this.canvas === before) return made
    const how = aside ? 'aside' : run !== undefined && run === this.during ? 'more' : 'step'
    if (aside) this.ways = carried(this.ways, before, this.canvas)
    else this.during = run ?? null
    if (this.shared) this.shared.push(before, this.canvas, how)
    else if (how === 'step') this.ways = recorded(this.ways, before)
    if (aside) this.commit()
    else this.note.wentAhead(this.commit)
    return made
  }
  edit(change: (canvas: Canvas) => Canvas, run?: string, aside?: boolean): boolean {
    this.follow()
    const was = this.canvas
    this.make((canvas) => ({ canvas: change(canvas) }), run, aside)
    return this.canvas !== was
  }
  relinked(change: (canvas: Canvas) => Canvas): string | null {
    this.follow()
    if (change(this.canvas) === this.canvas) return null
    this.part()
    const before = this.note.text
    return this.edit(change, undefined, true) ? before : null
  }
  ended() {
    this.during = null
  }
  private back(to: Canvas) {
    this.show(stamped(this.canvas, to, Date.now()))
    this.note.wentAhead(this.commit)
  }
  takeBack(run: string): boolean {
    if (this.readOnly || this.during !== run) return false
    this.during = null
    if (this.shared) return this.shared.undo()
    const [before, ...undo] = this.ways.undo
    if (!before) return false
    this.ways = { ...this.ways, undo }
    this.back(before)
    return true
  }
  walk(way: 'undo' | 'redo') {
    this.during = null
    if (this.readOnly) return
    if (this.shared) {
      this.shared[way]()
      return
    }
    const [to] = this.ways[way]
    if (!to) return
    this.ways = walked(this.ways, way, this.canvas)
    this.back(to)
  }
  arrived(canvas: Canvas) {
    const { icon = null, iconColor = null } = this.canvas
    this.show({ ...canvas, icon, iconColor })
    if (this.shared) this.note.wentAhead(this.commit)
  }
  handsAre(hands: readonly Hand[]) {
    this.hands = hands
  }
  historyIs(reachable: Reachable) {
    this.reachable = reachable
  }
  part() {
    this.note.draw()
  }
  follow(): boolean {
    const { revision, text } = this.note
    if (revision === this.at) return false
    this.at = revision
    const [arrived, ours] = [this.kind.parse(text), this.canvas]
    const restored = this.note.restoredAt === revision && !this.readOnly
    const changed = this.note.dirty || ours !== this.held[0] || (this.views.length > 0 && this.ways.undo.length > 0)
    if (!restored && (this.shared || changed)) {
      const together = weighs(arrived) ? this.with(arrived) : ours
      this.ways = carried(this.ways, ours, together)
      this.show(together)
      this.shared?.push(ours, together, 'aside')
      this.commit()
      return true
    }
    this.held = [arrived, ...this.held.slice(-1)]
    this.said = null
    if (restored) this.edit(() => arrived)
    else {
      this.ways = carried(this.ways, ours, arrived)
      this.show(arrived)
      void this.warm()
    }
    return true
  }
  private with(arrived: Canvas): Canvas {
    const was = this.kind.parse(written(this.kind.runs(begunFrom(this.held, arrived))).text)
    const { icon = null, iconColor = null, extras } = arrived
    const together: Canvas = { ...mergedOver(was, this.canvas, arrived, mergedOn), icon, iconColor }
    if (extras) together.extras = extras
    else delete together.extras
    return together
  }
  private based(): Written {
    return (this.said ??= written(this.kind.runs(this.held[0])))
  }
  private async warm() {
    const [last] = this.held
    const { ink } = last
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
    if (this.held[0] === last) this.based()
  }
}
const planes = new WeakMap<NoteDoc, NotePlane>()
let views: readonly CanvasStore[] = []
owes('words', () => eachAlone(views, (view) => view.part()))
