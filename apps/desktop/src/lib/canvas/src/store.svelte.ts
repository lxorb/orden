import { type Camera, clampScale, CLOSEST, framingBox, Motion, panned, turnOf, zoomed } from '../../camera/src/api'
import type { Canvas } from '@orden/markdown/canvas'
import {
  type Box,
  idSet,
  pickedBox,
  planeBox,
  removed,
  type TextNode,
  withNode,
  withText,
  type WordsSize,
} from '../../plane/src/api'
import { CANVAS, NotePlane } from './note-plane.svelte'
import { type KeptView, viewKept, viewOf } from './place'
import { stillness } from '../../platform/src/api'
import type { NoteDoc, Tab } from '../../documents/src/api'

const PADDING = 48
const UNFRAMED: Camera = { x: 0, y: 0, scale: 1 }
const writingOf = (id: string): string => `writing:${id}`
interface Sighted {
  x: number
  y: number
  width: number
  height: number
}
export class CanvasStore {
  readonly plane: NotePlane
  get canvas(): Canvas {
    return this.plane.canvas
  }
  readonly ink = $derived(this.canvas.ink)
  picked = $state.raw<string[]>([])
  readonly pickedSet = $derived(idSet(this.picked))
  readonly pickedInk = $derived.by(() => {
    const picked = this.pickedSet
    return this.ink.filter(({ id }) => picked.has(id))
  })
  #editing = $state<string | null>(null)
  get editing(): string | null {
    return this.#editing
  }
  set editing(id: string | null) {
    const next = this.readOnly ? null : id
    const was = this.#editing
    if (next === was) return
    this.caret = null
    this.foot = null
    this.#editing = next
    if (was !== null) this.left(was)
  }
  foot = $state<number | null>(null)
  asWritten(box: Box): Box {
    return { ...box, height: Math.max(box.height, (this.foot ?? box.y) - box.y) }
  }
  wordsSize: ((node: TextNode) => WordsSize) | null = null
  size: { readonly width: number; readonly height: number } | null = null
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
  protected left(id: string) {
    const placed = this.placed === id
    this.placed = null
    const node = this.canvas.nodes.find((one) => one.id === id)
    const blank = node?.type === 'text' && node.bare && !node.text.trim()
    if (blank && !(placed && this.plane.takeBack(writingOf(id)))) {
      this.edit((canvas) => removed(canvas, [id]), writingOf(id))
    }
    this.plane.ended()
  }
  caret = $state.raw<{ id: string; x: number; y: number } | null>(null)
  get readOnly(): boolean {
    return this.plane.readOnly
  }
  readonly tab: Tab
  readonly note: NoteDoc
  protected readonly restored: KeptView | null
  constructor(tab: Tab, kind = CANVAS) {
    this.tab = tab
    this.note = tab.note
    this.plane = NotePlane.of(this.note, kind)
    this.plane.came(this)
    this.restored = tab.camera === undefined ? viewOf(tab.path) : null
    const kept = this.restored
    if (kept) this.tab.camera = { x: kept.x, y: kept.y, scale: kept.scale }
  }
  static drawing(note: NoteDoc, tabs: readonly Tab[]): CanvasStore | null {
    return NotePlane.shown(note)?.views.find((view) => tabs.includes(view.tab)) ?? null
  }
  get path(): string | null {
    return this.note.path
  }
  get camera(): Camera {
    return this.tab.camera ?? UNFRAMED
  }
  set camera(next: Camera) {
    this.tab.camera = { ...next, scale: clampScale(next.scale, this.closest) }
  }
  comesNear?(node: Box): void
  protected get closest(): number {
    return CLOSEST
  }
  readonly motion = new Motion<Sighted>({
    camera: () => this.camera,
    pan: (dx, dy) => this.pan(dx, dy),
    zoom: (at, by) => this.zoomNow(at, by),
    limit: (scale) => clampScale(scale, this.closest),
    still: stillness,
  })
  held(next: Camera): Camera {
    return next
  }
  pan(dx: number, dy: number) {
    this.camera = this.held(panned(this.camera, dx, dy))
  }
  look(next: Camera) {
    this.motion.stop()
    this.camera = this.held(next)
  }
  protected zoomNow(at: Sighted, by: number) {
    this.camera = this.held(zoomed(this.camera, at.width, at.height, at.x, at.y, by, this.closest))
  }
  protected get keptView(): KeptView {
    return this.camera
  }
  get framed(): boolean {
    return this.tab.camera !== undefined
  }
  get box() {
    return pickedBox(this.canvas, this.picked)
  }
  make<T extends { canvas: Canvas }>(change: (canvas: Canvas) => T, run?: string): T | null {
    return this.plane.make(change, run)
  }
  edit(change: (canvas: Canvas) => Canvas, run?: string): boolean {
    return this.plane.edit(change, run)
  }
  undo() {
    this.plane.walk('undo')
  }
  redo() {
    this.plane.walk('redo')
  }
  gone() {
    this.editing = null
    this.part()
    this.plane.went(this)
  }
  part() {
    this.plane.part()
    if (this.framed) viewKept(this.tab.path, this.keptView)
  }
  keepPicked() {
    if (!this.picked.length && this.editing === null) return
    const { nodes, edges } = this.canvas
    const wanted = idSet([...this.picked, this.editing ?? ''])
    const idsHeld = (things: readonly { id: string }[]) => things.flatMap(({ id }) => (wanted.has(id) ? [id] : []))
    const held = idSet([
      ...idsHeld(nodes.filter((node) => !node.locked)),
      ...idsHeld(edges),
      ...idsHeld(this.pickedInk),
    ])
    const kept = this.picked.filter((id) => held.has(id))
    if (kept.length !== this.picked.length) this.picked = kept
    if (this.editing !== null && !held.has(this.editing)) this.editing = null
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
    const box = planeBox(this.canvas)
    if (box) this.look(this.framingTurned(box, width, height))
  }
  private endsOfEdges(ids: readonly string[]): string[] {
    const wanted = idSet(ids)
    return this.canvas.edges.filter((edge) => wanted.has(edge.id)).flatMap((edge) => [edge.fromNode, edge.toNode])
  }
  private framingTurned(box: Sighted, width: number, height: number): Camera {
    const turn = turnOf(this.camera)
    const [cos, sin] = [Math.abs(Math.cos(turn)), Math.abs(Math.sin(turn))]
    const across = box.width * cos + box.height * sin
    const down = box.width * sin + box.height * cos
    const [x, y] = [box.x + (box.width - across) / 2, box.y + (box.height - down) / 2]
    const framed = framingBox({ x, y, width: across, height: down }, width, height - this.finder, PADDING)
    return panned(turn ? { ...framed, turn } : framed, 0, this.finder / 2)
  }
  finder = $state(0)
  underFind(room: number) {
    this.finder = room
  }
  frame(width: number, height: number) {
    this.frameOver(this.picked, width, height)
  }
  frameOver(ids: readonly string[], width: number, height: number) {
    const box = pickedBox(this.canvas, ids) ?? pickedBox(this.canvas, this.endsOfEdges(ids))
    if (box) this.look(this.framingTurned(box, width, height))
    else this.fit(width, height)
  }
}
