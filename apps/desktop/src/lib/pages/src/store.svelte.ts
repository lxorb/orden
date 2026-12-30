import { added, columnHeight, GUTTER, grown, lowestOf, pagesOf, pageShowing, settled } from '@orden/markdown/pages'
import { untrack } from 'svelte'
import { type Camera, clampScale, PAPER_CLOSEST, screenPoint } from '../../camera/src/api'
import { type CanvasNode, isPage, leanOf, type PageNode } from '@orden/markdown/canvas'
import { type Box, steady, strokeBox } from '../../plane/src/api'
import { type BarRoom, CANVAS, type KeptView, CanvasStore, type PlaneKind, UNDER_WORDS } from '../../canvas/src/api'
import type { Highlight, PaperAt, PdfHeading } from '../../pdf/src/api'
import { placeOf } from '../../sharing/src/api'
import { viewport } from '../../ui-kit/src/api'
import type { Tab } from '../../documents/src/api'

const MARGIN = 28
const ASIDE = 16
export const READING = 1.15
export const MOST_OF_A_PAGE = 0.6
export const PEEK = 88
const SNAP_REACH = 40
const TALLEST = 8_000_000
interface Scroll {
  left: number
  top: number
}
export const stands = (one: Scroll, other: Scroll): boolean =>
  Math.abs(one.left - other.left) < 1 && Math.abs(one.top - other.top) < 1
const NOTEBOOK: PlaneKind = {
  parse: (text) => settled(CANVAS.parse(text)),
  print: (canvas) => CANVAS.print(settled(canvas)),
  fitting: (canvas) => grown(settled(canvas), lowestOf(canvas, strokeBox)),
}
export class PagesStore extends CanvasStore {
  constructor(tab: Tab) {
    super(tab, NOTEBOOK)
    if (!this.restored) return
    this.tab.zoomChosen = this.restored.chose === true
    this.tab.cameraHeight = this.restored.height ?? 0
  }
  pane = $state.raw<{ width: number; height: number }>({ width: 0, height: 0 })
  private near = $state.raw<Camera | null>(null)
  override get camera(): Camera {
    return this.near ?? super.camera
  }
  override set camera(next: Camera) {
    if (this.near) this.near = next
    else super.camera = next
  }
  override comesNear(node: CanvasNode) {
    if (this.editing === null || this.near || !this.framed) return
    const { x, y, width, height } = node
    const room = this.pane.width - 2 * ASIDE
    const scale = Math.max(this.camera.scale, Math.min(1, room / width))
    const lean = leanOf(node)
    this.near = this.held({ x: x + width * lean + (0.5 - lean) * (room / scale), y: y + height / 2, scale })
  }
  protected override left(id: string) {
    this.onPaper()
    super.left(id)
  }
  private onPaper() {
    this.motion.stop()
    this.near = null
  }
  outline = $state.raw<readonly PdfHeading[]>([])
  outlineOf = $state<string | null>(null)
  marks = $state.raw<readonly Highlight[]>([])
  paperAt(file: string, root: string | null): PaperAt {
    return { file, note: placeOf(this.tab.note), root, card: false }
  }
  private stood = { width: 0, height: 0 }
  measured(width: number, height: number) {
    if (width && height) this.keepingFound(() => this.sized(width, height))
  }
  private sized(width: number, height: number) {
    const pane = untrack(() => this.pane)
    if (pane.width !== width || pane.height !== height) this.pane = { width, height }
    if (this.near) return
    const was = this.stood
    const resized = was.width !== width || was.height !== height
    this.stood = { width, height }
    const { opening } = this
    const typing = viewport.typing && was.width === width
    untrack(() => {
      if (!this.framed || !this.widest) return
      const { scale, x } = this.camera
      if (this.tab.zoomChosen || typing) {
        if (resized) this.stand(scale, this.line, x)
      } else if (resized || scale !== opening) this.open()
    })
  }
  private bar = $state.raw<BarRoom | null>(null)
  besideBar(room: BarRoom) {
    this.coveredBy(() => (this.bar = room))
  }
  override underFind(room: number) {
    this.coveredBy(() => super.underFind(room))
  }
  private coveredBy(change: () => void) {
    this.keepingFound(() => {
      change()
      untrack(() => {
        if (this.framed && this.pane.height) this.camera = this.held(this.camera)
      })
    })
  }
  private found: Box | null = null
  get seesFound(): boolean {
    if (!this.found) return false
    const { camera, pane } = this
    const { x, y } = screenPoint(camera, pane.width, pane.height, this.found)
    const [right, bottom] = [x + this.found.width * camera.scale, y + this.found.height * camera.scale]
    const across = x >= this.clear('left') && right <= pane.width - this.clear('right')
    return across && y >= this.clear('top') && bottom <= pane.height - this.clear('bottom')
  }
  private shownAt: Camera | null = null
  get asShown(): boolean {
    return this.camera === this.shownAt
  }
  show(found: Box | null) {
    this.found = found
    if (found && !this.seesFound) {
      this.onPaper()
      const { scale } = this.camera
      const x = found.x + found.width / 2 + (this.clear('right') - this.clear('left')) / 2 / scale
      const y = found.y + found.height / 2 + (this.clear('bottom') - this.clear('top')) / 2 / scale
      this.look({ x, y, scale })
    }
    this.shownAt = this.camera
  }
  private keepingFound(change: () => void) {
    const kept = untrack(() => this.asShown)
    change()
    if (kept) untrack(() => this.show(this.found))
  }
  private chose() {
    if (!this.near) this.tab.zoomChosen = true
  }
  protected override get keptView(): KeptView {
    const view = { ...super.camera, height: this.tab.cameraHeight }
    return this.tab.zoomChosen ? { ...view, chose: true } : view
  }
  readonly pages = $derived.by(steady(() => pagesOf(this.canvas)))
  get tall(): number {
    return columnHeight(this.pages)
  }
  private readonly reach = $derived.by(() =>
    this.canvas.nodes.reduce(
      (most, node) => (isPage(node) ? most : Math.max(most, node.y + node.height)),
      this.foot ?? 0,
    ),
  )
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
    return Math.min(PAPER_CLOSEST, TALLEST / Math.max(1, this.tall))
  }
  override held(next: Camera): Camera {
    const scale = clampScale(next.scale, this.closest)
    const { left, right, first, last } = this.limits(scale)
    return { x: Math.min(Math.max(next.x, left), right), y: Math.min(Math.max(next.y, first), last), scale }
  }
  get room() {
    const { width, height } = this.pane
    const { x, y, scale } = this.camera
    const { left, right, first, last } = this.limits(scale)
    return {
      width: (right - left) * scale + width,
      height: (last - first) * scale + height,
      origin: { x: width / 2 - left * scale, y: height / 2 - first * scale },
      at: { left: (x - left) * scale, top: (y - first) * scale },
    }
  }
  scrolled(left: number, top: number) {
    const { at } = this.room
    const { x, y, scale } = this.camera
    if (!stands(at, { left, top }))
      this.camera = { x: x + (left - at.left) / scale, y: y + (top - at.top) / scale, scale }
  }
  private clear(dock: BarRoom['dock']): number {
    return MARGIN + (this.bar?.dock === dock ? this.bar.thick : 0) + (dock === 'top' ? this.finder : 0)
  }
  private limits(scale: number) {
    const beyond = (this.widest - this.pane.width / scale) / 2
    const left = -Math.max(0, beyond + this.clear('left') / scale)
    const right = Math.max(0, beyond + this.clear('right') / scale)
    const half = this.pane.height / scale / 2
    const over = this.clear('top') / scale
    const under = this.clear('bottom') / scale
    const below = this.canAdd ? GUTTER + Math.max(PEEK / scale, under) : under
    const { tall, reach } = this
    const first = half - over
    const last = Math.max(tall + below, reach + UNDER_WORDS / scale) - half
    const middle = (Math.max(tall, reach) + under - over) / 2
    return last < first ? { left, right, first: middle, last: middle } : { left, right, first, last }
  }
  turnToPaper(paper: number) {
    const at = this.pages.findIndex((one) => one.page === paper)
    this.turnTo(at >= 0 ? at + 1 : paper)
  }
  private atPage(number: number): number | null {
    const page = this.pages[Math.min(Math.max(1, Math.round(number)), this.pages.length) - 1]
    return page ? page.y + (this.pane.height / 2 - MARGIN) / this.camera.scale : null
  }
  turnTo(number: number) {
    this.onPaper()
    const y = this.atPage(number)
    if (y !== null) this.look({ ...this.camera, y })
  }
  glideTo(number: number) {
    this.onPaper()
    const y = this.atPage(number)
    if (y !== null) this.glide(y)
  }
  glides = false
  private glide(y: number) {
    this.look({ ...this.camera, y })
    this.glides = true
  }
  open(keepTop = true) {
    this.fitTo(this.opening, keepTop)
  }
  private fitTo(scale: number, keepTop: boolean) {
    if (scale && this.pane.height) this.stand(scale, keepTop ? this.line : 0)
  }
  private get line(): number {
    const { y, scale } = this.camera
    return y - ((this.tab.cameraHeight || this.pane.height) / 2 - MARGIN) / scale
  }
  private stand(scale: number, line: number, x = 0) {
    const { height } = this.pane
    this.tab.cameraHeight = height
    this.look({ x, y: line + (height / 2 - MARGIN) / scale, scale })
  }
  zoomBy(by: number) {
    const { width, height } = this.pane
    this.glideAt({ x: width / 2, y: height / 2 }, by)
  }
  glideAt(at: { x: number; y: number }, by: number, ease?: number) {
    this.chose()
    this.motion.zoom({ ...at, ...this.pane }, by, ease)
  }
  zoomAt(at: { x: number; y: number }, by: number) {
    this.chose()
    this.motion.stop()
    this.zoomNow({ ...at, ...this.pane }, by)
  }
  pinch(point: { x: number; y: number }, at: { x: number; y: number }, wanted: number) {
    this.chose()
    const scale = clampScale(wanted, this.closest)
    const { width, height } = this.pane
    this.look({ x: point.x - (at.x - width / 2) / scale, y: point.y - (at.y - height / 2) / scale, scale })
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
    this.chose()
    const scale = clampScale(
      Math.min((this.pane.width - 2 * MARGIN) / page.width, (this.pane.height - 2 * MARGIN) / page.height),
    )
    this.look({ x: 0, y: page.y + page.height / 2, scale })
  }
  zoomTo(scale: number) {
    if (!this.pane.height) return
    this.chose()
    const wanted = clampScale(scale, this.closest)
    this.look({ ...this.camera, y: this.top + this.pane.height / wanted / 2, scale: wanted })
  }
  fitAgain() {
    this.chose()
    this.fitTo(this.fitted, true)
  }
  addPage(after: string | null = null): number {
    if (!this.canAdd) return 0
    const made = this.make((canvas) => added(canvas, after))
    return pagesOf(this.canvas).findIndex((one) => one.id === made?.id) + 1
  }
  snapToPage() {
    const { y, scale } = this.camera
    const at = this.top + MARGIN / scale
    const [by] = this.pages.map((page) => page.y - at).sort((one, other) => Math.abs(one) - Math.abs(other))
    if (by && Math.abs(by) * scale <= SNAP_REACH) this.glide(y + by)
  }
}
