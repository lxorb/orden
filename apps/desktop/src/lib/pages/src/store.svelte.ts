import {
  added,
  columnHeight,
  GUTTER,
  grown,
  lowestOf,
  pageCount,
  pagesOf,
  pageShowing,
  settled,
} from '@orden/markdown/pages'
import { untrack } from 'svelte'
import { type Camera, clampScale, PAPER_CLOSEST, zoomed } from '../../camera/src/api'
import { type Canvas, canvasRuns, type PageNode, readCanvas, takeParsed } from '@orden/markdown/canvas'
import { strokeBox } from '../../plane/src/api'
import { type BarRoom, type KeptView, CanvasStore, type Sighted } from '../../canvas/src/api'
import type { Highlight, PaperAt, PdfHeading } from '../../pdf/src/api'
import { stillness } from '../../platform/src/api'
import { viewport } from '../../ui-kit/src/api'
import { snapBy } from './snap'
import type { Tab } from '../../documents/src/api'

const MARGIN = 28
export const READING = 1.15
export const MOST_OF_A_PAGE = 0.6
export const PEEK = 88
const SETTLE = 420
const SNAP_SETTLE = 200
const WHEEL_SETTLE = 120
export class PagesStore extends CanvasStore {
  constructor(tab: Tab) {
    super(tab)
    if (!this.restored) return
    this.tab.zoomChosen = this.restored.chose === true
    this.tab.cameraHeight = this.restored.height ?? 0
  }
  pane = $state.raw<{ width: number; height: number }>({ width: 0, height: 0 })
  outline = $state.raw<readonly PdfHeading[]>([])
  outlineOf = $state<string | null>(null)
  marks = $state.raw<readonly Highlight[]>([])
  private get chose(): boolean {
    return this.tab.zoomChosen
  }
  private set chose(chosen: boolean) {
    this.tab.zoomChosen = chosen
  }
  paperAt(file: string, root: string | null): PaperAt {
    return { file, note: this.path, root, shared: this.tab.note.shared }
  }
  measured(width: number, height: number) {
    if (!width || !height) return
    const was = untrack(() => this.pane)
    const resized = was.width !== width || was.height !== height
    if (resized) this.pane = { width, height }
    const { opening } = this
    const typing = viewport.typing && was.width === width
    untrack(() => {
      if (!this.framed || !this.widest) return
      const { scale, x } = this.camera
      if (this.chose || typing) {
        if (resized) this.stand(scale, this.line, x)
      } else if (resized || scale !== opening) this.open()
    })
  }
  private bar = $state.raw<BarRoom | null>(null)
  besideBar(room: BarRoom) {
    this.bar = room
    untrack(() => {
      if (this.framed && this.pane.height) this.camera = this.held(this.camera)
    })
  }
  private theirs() {
    this.chose = true
  }
  protected override get keptView(): KeptView {
    const view = { ...this.camera, height: this.tab.cameraHeight }
    return this.chose ? { ...view, chose: true } : view
  }
  get pages() {
    return pagesOf(this.canvas)
  }
  get count(): number {
    return pageCount(this.canvas)
  }
  get tall(): number {
    return columnHeight(this.pages)
  }
  get widest(): number {
    return this.pages.reduce((most, page) => Math.max(most, page.width), 0)
  }
  get last(): PageNode | null {
    return this.pages[this.pages.length - 1] ?? null
  }
  get canAdd(): boolean {
    return !this.readOnly && this.pages.length > 0
  }
  get slot(): { x: number; y: number; width: number; height: number } | null {
    const last = this.last
    if (!last || !this.canAdd) return null
    return { x: last.x, y: this.tall + GUTTER, width: last.width, height: last.height }
  }
  get top(): number {
    return this.camera.y - this.pane.height / this.camera.scale / 2
  }
  get showing(): number {
    return pageShowing(this.pages, this.top, this.pane.height / this.camera.scale)
  }
  protected override get closest(): number {
    return PAPER_CLOSEST
  }
  held(next: Camera): Camera {
    const scale = clampScale(next.scale, PAPER_CLOSEST)
    const beyond = (this.widest - this.pane.width / scale) / 2
    const aside = (dock: BarRoom['dock']) => Math.max(0, beyond + this.clear(dock) / scale)
    const x = Math.min(Math.max(next.x, -aside('left')), aside('right'))
    const { first, last } = this.limits(scale)
    return { x, y: Math.min(Math.max(next.y, first), last), scale }
  }
  private clear(dock: BarRoom['dock']): number {
    return MARGIN + (this.bar?.dock === dock ? this.bar.thick : 0)
  }
  private limits(scale: number): { first: number; last: number } {
    const half = this.pane.height / scale / 2
    const over = this.clear('top') / scale
    const under = this.clear('bottom') / scale
    const below = this.canAdd ? GUTTER + Math.max(PEEK / scale, under) : under
    const first = half - over
    const last = this.tall + below - half
    const middle = (this.tall + under - over) / 2
    return last < first ? { first: middle, last: middle } : { first, last }
  }
  get range(): { first: number; last: number } {
    return this.limits(this.camera.scale)
  }
  get bottom(): number {
    return this.range.last
  }
  get viewBottom(): number {
    return this.camera.y + this.pane.height / this.camera.scale / 2
  }
  turnToPaper(paper: number) {
    const at = this.pages.findIndex((one) => one.page === paper)
    this.turnTo(at >= 0 ? at + 1 : paper)
  }
  turnTo(number: number) {
    const page = this.pages[Math.min(Math.max(1, Math.round(number)), this.pages.length) - 1]
    if (!page) return
    this.halt()
    const down = this.pane.height / this.camera.scale
    this.camera = this.held({
      ...this.camera,
      y: page.y + down / 2 - MARGIN / this.camera.scale,
    })
  }
  open(keepTop = true) {
    this.fitTo(this.opening, keepTop)
  }
  fitWidth(keepTop = true) {
    this.fitTo(this.fitted, keepTop)
  }
  private fitTo(scale: number, keepTop: boolean) {
    if (!scale || !this.pane.height) return
    this.halt()
    this.stillZoom()
    this.stand(scale, keepTop ? this.line : 0)
  }
  private get line(): number {
    const { y, scale } = this.camera
    return y - ((this.tab.cameraHeight || this.pane.height) / 2 - MARGIN) / scale
  }
  private stand(scale: number, line: number, x = 0) {
    const { height } = this.pane
    this.tab.cameraHeight = height
    this.camera = this.held({ x, y: line + (height / 2 - MARGIN) / scale, scale })
  }
  zoomBy(by: number) {
    const { width, height } = this.pane
    this.glideAt({ x: width / 2, y: height / 2 }, by)
  }
  glideAt(at: { x: number; y: number }, by: number, ease?: number) {
    const { width, height } = this.pane
    this.theirs()
    this.halt()
    this.zoomToward({ ...at, width, height }, by, ease)
  }
  zoomAt(at: { x: number; y: number }, by: number) {
    this.theirs()
    this.halt()
    this.stillZoom()
    this.zoomNow({ ...at, ...this.pane }, by)
  }
  protected override zoomNow(at: Sighted, by: number) {
    const { width, height } = this.pane
    this.camera = this.held(zoomed(this.camera, width, height, at.x, at.y, by, PAPER_CLOSEST))
  }
  get fitted(): number {
    const widest = this.widest
    if (!widest || !this.pane.width) return 0
    return clampScale((this.pane.width - 2 * MARGIN) / widest)
  }
  readonly opening = $derived.by(() => {
    const across = this.fitted
    if (!across || !this.pane.height || viewport.device === 'phone') return across
    const tallest = this.pages.reduce((most, page) => Math.max(most, page.height), 0)
    const down = tallest ? (this.pane.height - 2 * MARGIN) / (MOST_OF_A_PAGE * tallest) : across
    return clampScale(Math.min(across, READING, down))
  })
  fitPage() {
    const page = this.pages[this.showing - 1] ?? this.last
    if (!page || !this.pane.width || !this.pane.height) return
    this.theirs()
    this.halt()
    this.stillZoom()
    const scale = clampScale(
      Math.min((this.pane.width - 2 * MARGIN) / page.width, (this.pane.height - 2 * MARGIN) / page.height),
    )
    this.camera = this.held({ x: 0, y: page.y + page.height / 2, scale })
  }
  zoomTo(scale: number) {
    if (!this.pane.height) return
    this.theirs()
    this.halt()
    this.stillZoom()
    const wanted = clampScale(scale, PAPER_CLOSEST)
    this.camera = this.held({
      ...this.camera,
      y: this.top + this.pane.height / wanted / 2,
      scale: wanted,
    })
  }
  fitAgain() {
    this.theirs()
    this.fitWidth()
  }
  addPage(after: string | null = null): number {
    if (!this.canAdd) return 0
    const { canvas, id } = added(this.canvas, after)
    this.edit(canvas)
    const at = pagesOf(this.canvas).findIndex((one) => one.id === id)
    return at < 0 ? 0 : at + 1
  }
  glideTo(number: number) {
    const page = this.pages[Math.min(Math.max(1, Math.round(number)), this.pages.length) - 1]
    if (!page) return
    const down = this.pane.height / this.camera.scale
    this.glideDown(page.y + down / 2 - MARGIN / this.camera.scale, SETTLE)
  }
  snapToPage(): boolean {
    const scale = this.camera.scale
    if (!this.pane.height || !scale) return false
    const rest = this.goal ?? this.camera.y
    const by = snapBy(
      this.pages.map((page) => page.y),
      this.top + rest - this.camera.y + MARGIN / scale,
      scale,
    )
    if (!by) return false
    this.glideDown(rest + by, SNAP_SETTLE)
    return true
  }
  scrollBy(by: { x: number; y: number }, glides: boolean) {
    const { x, y, scale } = this.camera
    const to = this.held({ ...this.camera, x: x + by.x / scale, y: (this.goal ?? y) + by.y / scale })
    this.halt()
    if (!glides) {
      this.camera = to
      return
    }
    this.glideDown(to.y, WHEEL_SETTLE)
    if (this.gliding) this.goal = to.y
  }
  private glideDown(y: number, settle: number) {
    const wanted = this.held({ ...this.camera, y })
    this.halt()
    this.stillZoom()
    const from = this.camera.y
    if (stillness() || typeof requestAnimationFrame !== 'function' || from === wanted.y) {
      this.camera = wanted
      return
    }
    const began = Date.now()
    const step = () => {
      const part = Math.min(1, (Date.now() - began) / settle)
      const eased = 1 - (1 - part) ** 3
      this.camera = this.held({ ...this.camera, y: from + (wanted.y - from) * eased })
      if (part < 1) this.gliding = requestAnimationFrame(step)
      else this.halt()
    }
    this.gliding = requestAnimationFrame(step)
  }
  halt() {
    if (!this.gliding) return
    if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(this.gliding)
    this.gliding = 0
    this.goal = null
  }
  private gliding = 0
  private goal: number | null = null
  override edit(next: Canvas, run?: string) {
    super.edit(next === this.canvas ? next : grown(settled(next), lowestOf(next, strokeBox)), run)
  }
  protected override parse(text: string): Canvas {
    return settled(takeParsed(text) ?? readCanvas(text))
  }
  protected override runs(canvas: Canvas): string[][] {
    return canvasRuns(settled(canvas))
  }
}
