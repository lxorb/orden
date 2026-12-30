import { EVERYWHERE } from '@orden/contracts'
import type { IconNode } from 'lucide'
import Link from 'lucide/dist/esm/icons/link.mjs'
import AlignCenterHorizontal from 'lucide/dist/esm/icons/align-center-horizontal.mjs'
import AlignCenterVertical from 'lucide/dist/esm/icons/align-center-vertical.mjs'
import AlignEndHorizontal from 'lucide/dist/esm/icons/align-end-horizontal.mjs'
import AlignEndVertical from 'lucide/dist/esm/icons/align-end-vertical.mjs'
import AlignHorizontalSpaceAround from 'lucide/dist/esm/icons/align-horizontal-space-around.mjs'
import AlignStartHorizontal from 'lucide/dist/esm/icons/align-start-horizontal.mjs'
import AlignStartVertical from 'lucide/dist/esm/icons/align-start-vertical.mjs'
import AlignVerticalSpaceAround from 'lucide/dist/esm/icons/align-vertical-space-around.mjs'
import ArrowDown from 'lucide/dist/esm/icons/arrow-down.mjs'
import ArrowUp from 'lucide/dist/esm/icons/arrow-up.mjs'
import BringToFront from 'lucide/dist/esm/icons/bring-to-front.mjs'
import CopyPlus from 'lucide/dist/esm/icons/copy-plus.mjs'
import Crop from 'lucide/dist/esm/icons/crop.mjs'
import Download from 'lucide/dist/esm/icons/download.mjs'
import Expand from 'lucide/dist/esm/icons/expand.mjs'
import FileDown from 'lucide/dist/esm/icons/file-down.mjs'
import FileText from 'lucide/dist/esm/icons/file-text.mjs'
import Focus from 'lucide/dist/esm/icons/focus.mjs'
import Frame from 'lucide/dist/esm/icons/frame.mjs'
import Group from 'lucide/dist/esm/icons/group.mjs'
import Image from 'lucide/dist/esm/icons/image.mjs'
import Layers from 'lucide/dist/esm/icons/layers.mjs'
import LockOpen from 'lucide/dist/esm/icons/lock-open.mjs'
import Maximize from 'lucide/dist/esm/icons/maximize.mjs'
import Minus from 'lucide/dist/esm/icons/minus.mjs'
import MoveHorizontal from 'lucide/dist/esm/icons/move-horizontal.mjs'
import MoveLeft from 'lucide/dist/esm/icons/move-left.mjs'
import MoveRight from 'lucide/dist/esm/icons/move-right.mjs'
import RotateCcw from 'lucide/dist/esm/icons/rotate-ccw.mjs'
import Search from 'lucide/dist/esm/icons/search.mjs'
import SendToBack from 'lucide/dist/esm/icons/send-to-back.mjs'
import StickyNote from 'lucide/dist/esm/icons/sticky-note.mjs'
import Trash2 from 'lucide/dist/esm/icons/trash-2.mjs'
import Ungroup from 'lucide/dist/esm/icons/ungroup.mjs'
import ZoomIn from 'lucide/dist/esm/icons/zoom-in.mjs'
import {
  bounds,
  type Box,
  boxOf,
  cardsInLasso,
  coloured,
  connected,
  copied,
  DEFAULT_INK,
  exportCanvasPdf,
  exportCanvasPng,
  exportCanvasSvg,
  facingSide,
  GRID,
  growsWithWords,
  grouped,
  INK_STYLES,
  LEAST_TEXT,
  locking,
  movedBy,
  nodeAt,
  type Palette,
  pasted,
  placedAt,
  type Point,
  rectBetween,
  removed,
  snapped,
  strokeBox,
  strokesInLasso,
  type TextNode,
  ungrouped,
  withCropped,
  withEnds,
  withGroup,
  withLabel,
  withNode,
  withShape,
  withStroke,
  type Hit,
  type PendingStroke,
  type PutTool,
  type Tool,
  TOOLS,
} from '../../plane/src/api'
import { type Alignment, aligned, distributed, type Order, ordered } from './arrange'
import {
  type Canvas,
  type CanvasNode,
  DEFAULT_HEIGHT,
  DEFAULT_WIDTH,
  freshId,
  isShape,
  type Shape,
  type Side,
} from '@orden/markdown/canvas'
import { typedAddress } from '@orden/scan/typed'
import { toolKey } from './glyphs'
import { NotePlane } from './note-plane.svelte'
import { CanvasStore } from './store.svelte'
import { tools } from './tools.svelte'
import type { NoteDoc } from '../../documents/src/api'
import { pageLock } from '../../page-lock/src/api'
import { placeOf } from '../../sharing/src/api'
import { NOTCH, turned, turnOf } from '../../camera/src/api'
import {
  type Keystroke,
  DIVIDER,
  LOCK_MARK,
  type MenuEntry,
  type MenuItem,
  prompt,
  busy,
  viewport,
} from '../../ui-kit/src/api'
import { shortcuts } from '../../shortcuts/src/api'
import { accountAddress, storeImage, openHref, workspace } from '../../workspace/src/api'
import { chooseFiles, PICTURES } from '../../ui-controls/src/api'
import {
  folderOf,
  insideSpace,
  isPicturePath,
  relativeTo,
  withinSpace,
  fileBytes,
  spaceRelative,
} from '../../platform/src/api'
import { loading, pdfjs } from '../../pdf/src/api'
import { pdfPicture } from './pdf-picture'
import { croppable, cropPicture } from '../../picture-crop/src/api'

const NUDGE = 1
export const run = {
  connect(store: CanvasStore, from: string, fromSide: Side, to: string, toSide: Side | 'auto', head = true) {
    const made = store.make((canvas) => {
      const target = canvas.nodes.find((node) => node.id === to)
      const source = canvas.nodes.find((node) => node.id === from)
      if (!target || !source) return { canvas, id: null }
      const side = toSide === 'auto' ? facingSide(boxOf(target), boxOf(source)) : toSide
      return connected(canvas, from, fromSide, to, side, head)
    })
    if (made?.id) store.pick(made.id)
  },
  group(store: CanvasStore) {
    const made = store.make((canvas) => grouped(canvas, store.picked))
    if (made?.id) store.pick(made.id)
  },
  ungroup(store: CanvasStore) {
    const made = store.make((canvas) => ungrouped(canvas, store.picked))
    if (made?.ids.length) store.pickAll(made.ids)
  },
  write(store: CanvasStore, id = store.picked[0]): boolean {
    const node = store.canvas.nodes.find((one) => one.id === id)
    if (!node || (node.type !== 'text' && node.type !== 'shape')) return false
    store.pick(node.id)
    store.editing = node.id
    return true
  },
  writeAt(store: CanvasStore, id: string, at: { x: number; y: number }): boolean {
    if (!run.write(store, id)) return false
    store.caret = { id, ...at }
    keepTheCaret()
    return true
  },
  stroke(store: CanvasStore, pending: PendingStroke) {
    if (!pending.points.length) return
    const { opacity, ...rest } = pending
    const own = INK_STYLES[pending.tool].opacity
    const stroke = { id: freshId(), ...rest, ...(opacity === own ? {} : { opacity }) }
    store.edit((canvas) => withStroke(canvas, stroke))
  },
  eraseAll(store: CanvasStore) {
    store.edit((canvas) => (canvas.ink.length ? { ...canvas, ink: [] } : canvas))
  },
  lasso(store: CanvasStore, points: readonly Point[], partly = false, cards = false) {
    const held = cards ? store.canvas.nodes.filter((node) => node.type !== 'page') : []
    store.pickAll([...cardsInLasso(held, points, partly), ...strokesInLasso(store.canvas.ink, points, partly)])
  },
  remove(store: CanvasStore, ids: readonly string[] = store.picked) {
    if (!ids.length) return
    store.edit((canvas) => removed(canvas, ids))
    store.clearPicked()
  },
  duplicate(store: CanvasStore): boolean {
    if (!store.picked.length) return false
    const made = store.make((canvas) => copied(canvas, store.picked))
    if (made) store.pickAll(made.ids)
    return true
  },
  colour(store: CanvasStore, colour: string | null, during?: string) {
    store.edit((canvas) => coloured(canvas, store.picked, colour), during)
  },
  paste(store: CanvasStore, incoming: Canvas, text: string, at: Point) {
    if (incoming.nodes.length || incoming.ink.length) {
      const box = bounds([...incoming.nodes, ...incoming.ink.map(strokeBox)])
      const dx = box ? Math.round(at.x - box.x - box.width / 2) : 0
      const dy = box ? Math.round(at.y - box.y - box.height / 2) : 0
      const made = store.make((canvas) => pasted(canvas, incoming, dx, dy))
      if (made) store.pickAll(made.ids)
      return
    }
    const link = /^[a-z][a-z\d+.-]*:\/\/\S*$/i.test(text)
    putCard(store, link ? linkCard(text, ownBox('link', at)) : wordsCard(at, text))
  },
  dropPaths: placing(async (store, paths: readonly string[], at: Point) => {
    const root = canvasRoot(store)
    if (!root) return []
    const inside = await Promise.all(
      paths.flatMap((path) => {
        const file = withinSpace(root, path)
        return file ? [sizeOf(path, file).then((size) => ({ file, size }))] : []
      }),
    )
    const spot = stacked(at)
    return inside.map(({ file, size }) => fileCard(file, spot(size)))
  }),
  dropFiles(store: CanvasStore, files: readonly File[], at: Point): Promise<void> {
    return workspace.whileHeld(store.note, async () => {
      const all: CanvasNode[] = []
      const spot = stacked(at)
      for (const file of files) {
        const dropping = isPdfFile(file) ? run.dropPdf(store, file, spot) : run.dropImage(store, file, spot)
        all.push(...((await dropping.catch(failing(file.name))) ?? []))
      }
      pickOn(store.note, all)
    })
  },
  dropImage: placing(async (store, file: File, where: Where) => {
    if (store.readOnly) return []
    const label = 'Storing the image'
    const notePath = store.path ?? (await workspace.savedFirst(store.tab))
    const stored = await busy.run(label, () => storeImage(file, notePath)).catch(failing(label))
    const relative = stored && storedFile(store, notePath, stored)
    return relative ? [fileCard(relative, stacked(where)(await pictureSize(file)))] : []
  }),
  crop(store: CanvasStore, card: { id: string; file: string }, drawn: HTMLImageElement, path: string) {
    return cropPicture(drawn, path, (stored, size) => {
      const file = storedFile(store, path, stored)
      return (
        file !== null &&
        takes(store.note) &&
        NotePlane.change(store.note, (canvas) => withCropped(canvas, card, file, size))
      )
    })
  },
  dropPdf: placing(async (store, file: File, where: Where) => {
    if (store.readOnly) return []
    const task = loading(await pdfjs(), new Uint8Array(await file.arrayBuffer()))
    try {
      const doc = await task.promise.catch(() => null)
      if (!doc?.numPages) {
        busy.failed('That file could not be read')
        return []
      }
      const mode = await prompt.choose('app', {
        title: 'Import PDF',
        detail: 'Choose how to add the pages to the canvas.',
        options: [
          { id: 'single', label: 'Single page', primary: true },
          { id: 'all', label: 'All pages' },
        ],
      })
      if (!mode) return []
      let pages = Array.from({ length: doc.numPages }, (_, index) => index + 1)
      if (mode === 'single' && pages.length > 1) {
        const options = pages.map((number) => ({ id: String(number), label: `Page ${number}` }))
        const selected = await prompt.find('app', { title: 'Choose a page', placeholder: 'Search', options })
        if (!selected) return []
        pages = [Number(selected)]
      }
      const notePath = store.path ?? (await workspace.savedFirst(store.tab))
      if (!canvasRoot(store)) return []
      const made: CanvasNode[] = []
      const spot = stacked(where)
      const label = 'Import PDF'
      await busy
        .run(label, async () => {
          for (const number of pages) {
            const drawn = await pdfPicture(doc, number)
            if (!drawn) continue
            const name = `${file.name.replace(/\.pdf$/i, '')}-page-${number}.png`
            const stored = await storeImage(new File([drawn.png], name, { type: 'image/png' }), notePath)
            const relative = stored && storedFile(store, notePath, stored)
            if (relative) made.push(fileCard(relative, spot(drawn)))
          }
        })
        .catch(failing(label))
      return made
    } finally {
      await task.destroy().catch(() => undefined)
    }
  }),
  async open(store: CanvasStore, hit: Hit, at: Point) {
    if (hit.edge) return askLabel(store, hit.edge)
    const node = hit.node ? store.canvas.nodes.find((one) => one.id === hit.node) : null
    switch (node?.type) {
      case undefined:
        begin(store, textCard(ownBox('text', at)))
        return
      case 'text':
      case 'shape':
        if (!store.readOnly) run.write(store, node.id)
        return
      case 'group':
        return askLabel(store, node.id)
      case 'link':
        openHref(typedAddress(node.url) ?? node.url)
        return
      case 'file': {
        const root = canvasRoot(store)
        if (/^https?:\/\//i.test(node.file)) openHref(node.file)
        else if (root) await workspace.openEntry(insideSpace(root, node.file))
        return
      }
      case 'page':
    }
  },
  async toNote(store: CanvasStore, canvasPath: string | null) {
    const id = store.picked[0]
    const node = store.canvas.nodes.find((one) => one.id === id)
    if (node?.type !== 'text' || !node.text.trim()) return
    const root = canvasRoot(store)
    const folder = canvasPath === null ? root : folderOf(canvasPath)
    await later(store, async () => {
      const path = folder === null || !root ? null : await workspace.noteFrom(node.text, folder)
      if (!path || !root) return null
      return (canvas) => ({
        ...canvas,
        nodes: canvas.nodes.map((one) =>
          one.id === node.id && one.type === 'text' && one.text === node.text
            ? {
                ...fileCard(relativeTo(root, path), boxOf(one)),
                id: one.id,
                ...(one.color === undefined ? {} : { color: one.color }),
              }
            : one,
        ),
      })
    })
  },
  keys(store: CanvasStore, event: KeyboardEvent, view: KeyView): boolean {
    const tool = toolPressed(event)
    if (tool) {
      tools.pressed(tool, event)
      return true
    }
    if (nudged(store, event)) return true
    const act = ACTS.find(([id]) => shortcuts.pressed(id, event))?.[1]
    return act !== undefined && act(store, view) !== false
  },
}
type Arranging = (canvas: Canvas, ids: readonly string[]) => Canvas
const onPicked = (store: CanvasStore, how: Arranging) => store.edit((canvas) => how(canvas, store.picked))
export function nudged(store: CanvasStore, event: KeyboardEvent): boolean {
  const step = event.shiftKey ? GRID : NUDGE
  const arrow = { ...keystroke(event), shiftKey: false }
  const nudge = store.picked.length ? NUDGES.find(([id]) => shortcuts.pressed(id, arrow)) : undefined
  if (nudge) onPicked(store, (canvas, ids) => movedBy(canvas, ids, nudge[1] * step, nudge[2] * step))
  return nudge !== undefined
}
export const toolPressed = (event: KeyboardEvent): Tool | null =>
  TOOLS.find((tool) => shortcuts.pressed(toolKey(tool), event)) ?? null
const keystroke = (event: Keystroke): Keystroke => ({
  key: event.key,
  code: event.code,
  ctrlKey: event.ctrlKey,
  metaKey: event.metaKey,
  altKey: event.altKey,
  shiftKey: event.shiftKey,
  keyCode: event.keyCode,
})
const NUDGES: readonly (readonly [string, number, number])[] = [
  ['canvas.nudge.left', -1, 0],
  ['canvas.nudge.right', 1, 0],
  ['canvas.nudge.up', 0, -1],
  ['canvas.nudge.down', 0, 1],
]
const ordersTo =
  (how: Order): Arranging =>
  (canvas, ids) =>
    ordered(canvas, ids, how)
const removing = (store: CanvasStore) => (store.picked.length ? run.remove(store) : false)
const ordering = (how: Order) => (store: CanvasStore) => void onPicked(store, ordersTo(how))
const ACTS: readonly (readonly [string, (store: CanvasStore, view: KeyView) => unknown])[] = [
  ['canvas.delete', removing],
  ['canvas.delete.alt', removing],
  ['canvas.duplicate', (store) => run.duplicate(store)],
  ['canvas.write', (store) => run.write(store)],
  ['canvas.group', (store) => run.group(store)],
  ['canvas.ungroup', (store) => run.ungroup(store)],
  ['canvas.fit', (store, view) => store.fit(view.width, view.height)],
  ['canvas.zoom.in', (store, view) => zoomedBy(store, view, NOTCH)],
  ['canvas.zoom.out', (store, view) => zoomedBy(store, view, 1 / NOTCH)],
  ['canvas.zoom.actual', actualSize],
  ['canvas.upright', upright],
  ['canvas.frame', (store, view) => store.frame(view.width, view.height)],
  ['canvas.find', (_store, view) => view.onfind()],
  ['canvas.front', ordering('front')],
  ['canvas.forward', ordering('forward')],
  ['canvas.back', ordering('back')],
  ['canvas.backward', ordering('backward')],
]
interface Pane {
  width: number
  height: number
}
function upright(store: CanvasStore, { width, height }: Pane): boolean {
  const turn = turnOf(store.camera)
  if (!turn) return false
  store.camera = turned(store.camera, width, height, width / 2, height / 2, -turn)
  return true
}
function zoomedBy(store: CanvasStore, { width, height }: Pane, by: number) {
  store.motion.zoom({ x: width / 2, y: height / 2, width, height }, by)
}
export function actualSize(store: CanvasStore, pane: Pane) {
  zoomedBy(store, pane, 1 / store.motion.scaleGoal)
}
interface KeyView extends Pane {
  onfind: () => void
}
const PLACE_CARET = ['mousedown', 'dblclick'] as const
function keepTheCaret() {
  const swallow = (event: Event) => {
    event.preventDefault()
    event.stopImmediatePropagation()
  }
  const done = () => {
    for (const kind of PLACE_CARET) window.removeEventListener(kind, swallow, true)
    window.removeEventListener('pointerdown', done, true)
  }
  for (const kind of PLACE_CARET) window.addEventListener(kind, swallow, true)
  window.addEventListener('pointerdown', done, true)
}
const failing =
  (what: string) =>
  (error: unknown): null => {
    busy.failed(`${what}: ${error instanceof Error ? error.message : String(error)}`)
    return null
  }
const takes = (note: NoteDoc): boolean =>
  workspace.documents.includes(note) &&
  pageLock.editable(note) &&
  (note.shared === null || workspace.tabs.some((tab) => tab.note === note))
const pickOn = (note: NoteDoc, cards: readonly CanvasNode[]) => {
  if (cards.length) CanvasStore.drawing(note, workspace.tabs)?.pickAll(cards.map((card) => card.id))
}
function later({ note }: CanvasStore, work: () => Promise<((canvas: Canvas) => Canvas) | null>): Promise<boolean> {
  return workspace.whileHeld(note, async () => {
    const how = await work()
    if (!how) return false
    if (takes(note)) return NotePlane.change(note, how)
    busy.failed(`${note.shown} could not be written.`)
    return false
  })
}
async function putLater(store: CanvasStore, work: () => Promise<CanvasNode[]>): Promise<CanvasNode[]> {
  let cards: CanvasNode[] = []
  const put = await later(store, async () => {
    cards = await work()
    return cards.length ? (canvas) => cards.reduce((next, card) => withNode(next, card), canvas) : null
  })
  if (!put) return []
  pickOn(store.note, cards)
  return cards
}
function placing<A extends unknown[]>(work: (store: CanvasStore, ...args: A) => Promise<CanvasNode[]>) {
  return (store: CanvasStore, ...args: A) => putLater(store, () => work(store, ...args))
}
const linkCard = (url: string, box: Box): CanvasNode => ({ ...box, id: freshId(), type: 'link', url })
const fileCard = (file: string, box: Box): CanvasNode => ({ ...box, id: freshId(), type: 'file', file })
const textCard = (box: Box, text = ''): TextNode => ({ ...box, id: freshId(), type: 'text', text })
function putCard(store: CanvasStore, card: CanvasNode) {
  if (store.edit((canvas) => withNode(canvas, card))) store.pick(card.id)
}
function begin(store: CanvasStore, node: TextNode) {
  if (store.readOnly) return
  store.place(node)
  keepTheCaret()
}
function beginWords(store: CanvasStore, node: TextNode) {
  if (store.readOnly) return
  begin(store, node)
  tools.choose('select')
}
export function putWords(store: CanvasStore, box: Box) {
  beginWords(store, { ...textCard({ ...box, width: Math.max(LEAST_TEXT, box.width) }), bare: true })
}
export function writeText(store: CanvasStore, at: Point, screen: Point) {
  const texts = store.canvas.nodes.filter((node) => growsWithWords(node) && !node.locked)
  const under = nodeAt(texts, at, 0)
  if (under && !store.readOnly) {
    run.writeAt(store, under.id, screen)
    tools.choose('select')
  } else beginWords(store, wordsCard(at))
}
interface Size {
  width: number
  height: number
}
type Spots = (size: Size) => Box
type Where = Point | Box | Spots
function stacked(where: Where): Spots {
  if (!('x' in where)) return where
  if ('width' in where) return () => where
  let below: number | null = null
  return ({ width, height }) => {
    const spot = placedAt(where, width, height)
    const box = below === null ? spot : { ...spot, y: snapped(below) }
    below = box.y + height + GRID
    return box
  }
}
export function isPdfFile(file: File): boolean {
  return file.type === 'application/pdf' || /\.pdf$/i.test(file.name)
}
async function askLabel(store: CanvasStore, id: string) {
  if (store.readOnly) return
  const node = store.canvas.nodes.find((one) => one.id === id)
  const was =
    node?.type === 'group' ? (node.label ?? '') : (store.canvas.edges.find((one) => one.id === id)?.label ?? '')
  await later(store, async () => {
    const answer = await prompt.ask({ note: store.note }, { title: 'Name this', value: was, confirmLabel: 'Save' })
    return answer === null ? null : (canvas) => withLabel(canvas, id, answer)
  })
}
export async function pictureSize(file: Blob): Promise<Size> {
  const drawn = typeof createImageBitmap === 'function' ? await createImageBitmap(file).catch(() => null) : null
  const { width, height } = drawn ?? { width: 0, height: 0 }
  drawn?.close()
  return width && height ? ownShape(width, height) : ownSize('picture')
}
function ownShape(width: number, height: number): Size {
  const own = ownSize('picture')
  const longest = Math.max(width, height)
  const scale = Math.min(own.width / longest, Math.max(1, (GRID * 4) / longest))
  return {
    width: Math.max(GRID, Math.round(width * scale)),
    height: Math.max(GRID, Math.round(height * scale)),
  }
}
function sizeOf(path: string, file: string): Promise<Size> {
  const picture = isPicturePath(file)
  const size = picture
    ? fileBytes(path).then((bytes) => pictureSize(new Blob([bytes as Uint8Array<ArrayBuffer>])))
    : /\.pdf$/i.test(file)
      ? paperSize(path)
      : Promise.resolve(ownSize('file'))
  return size.catch(() => ownSize(picture ? 'picture' : 'file'))
}
async function paperSize(path: string): Promise<Size> {
  const task = loading(await pdfjs(), await fileBytes(path))
  try {
    const page = await (await task.promise).getPage(1)
    const { width, height } = page.getViewport({ scale: 1 })
    return width > 0 && height > 0 ? ownShape(width, height) : ownSize('file')
  } finally {
    await task.destroy().catch(() => undefined)
  }
}
const SIZES: Record<Exclude<PutTool, Shape>, Size> = {
  text: { width: DEFAULT_WIDTH, height: DEFAULT_HEIGHT },
  words: { width: LEAST_TEXT, height: GRID * 2 },
  file: { width: DEFAULT_WIDTH, height: GRID * 9 },
  picture: { width: GRID * 16, height: Math.round(GRID * 16 * 0.7) },
  link: { width: DEFAULT_WIDTH, height: GRID * 4 },
  group: { width: GRID * 20, height: GRID * 12 },
}
const ownSize = (tool: PutTool): Size => (isShape(tool) ? { width: GRID * 6, height: GRID * 4 } : SIZES[tool])
function ownBox(tool: PutTool, at: Point): Box {
  const { width, height } = ownSize(tool)
  return placedAt(at, width, height)
}
const canvasRoot = (store: CanvasStore): string | null => workspace.rootAround(placeOf(store.note))
function storedFile(store: CanvasStore, notePath: string | null, stored: string): string | null {
  const root = canvasRoot(store)
  return accountAddress(stored) ?? (root && notePath ? spaceRelative(root, notePath, stored) : stored)
}
function wordsCard(at: Point, text = ''): TextNode {
  const { width, height } = ownSize('words')
  const box = { x: Math.round(at.x), y: Math.round(at.y - height / 2), width, height }
  return { ...textCard(box, text), bare: true, hug: 0 }
}
export async function put(store: CanvasStore, tool: PutTool, from: Point, to?: Point) {
  if (store.readOnly) return
  const box = to ? rectBetween(from, to) : ownBox(tool, from)
  if (isShape(tool)) {
    const [corner, other] = to ? [from, to] : [box, { x: box.x + box.width, y: box.y + box.height }]
    const colour = tools.colour === DEFAULT_INK ? undefined : tools.colour
    const made = store.make((canvas) => withShape(canvas, tool, corner, other, colour))
    if (made) store.pick(made.id)
    return
  }
  switch (tool) {
    case 'text':
      begin(store, textCard(box))
      return
    case 'words':
      putWords(store, box)
      return
    case 'group': {
      const id = freshId()
      store.edit((canvas) => withGroup(canvas, { ...box, id, type: 'group' }))
      store.pick(id)
      return
    }
    case 'link':
      await putLater(store, async () => {
        const url = await prompt.ask('app', {
          title: 'Which address',
          placeholder: 'Address',
          confirmLabel: 'Add',
        })
        return url ? [linkCard(url, box)] : []
      })
      return
    case 'file': {
      const root = canvasRoot(store)
      if (!root) return
      await putLater(store, async () => {
        const chosen = await prompt.find('app', {
          title: 'Which note',
          placeholder: 'Search',
          options: workspace.shownFiles.flatMap((one) => {
            const relative = withinSpace(root, one.path)
            return relative ? [{ id: relative, label: relative }] : []
          }),
        })
        return chosen ? [fileCard(chosen, box)] : []
      })
      return
    }
    case 'picture': {
      const [file] = await chooseFiles({ accept: PICTURES })
      if (!file) return
      await run.dropImage(store, file, box)
      return
    }
  }
}
interface MenuView extends KeyView {
  path: string | null
  name: string
  palette: Palette
  narrowed: boolean
  onnarrow: () => void
  trusted: boolean
  bare: boolean
  onBar?: boolean
  again: (rows: MenuEntry[], title: string) => void
  drawn: (id: string) => HTMLImageElement | null
  locked: string | null
}
export const copiesOnBar = (words: boolean) => !words || !viewport.touch
type Maybe<T> = T | false | '' | null | undefined
export const sections = (...groups: readonly Maybe<readonly Maybe<MenuItem>[]>[]): MenuEntry[] =>
  groups
    .map((rows) => (rows ? rows.flatMap((row): MenuEntry[] => (row ? [row] : [])) : []))
    .filter((rows) => rows.length)
    .flatMap((rows, index) => (index ? [DIVIDER, ...rows] : rows))
type Row = readonly [label: string, icon: IconNode, how: Arranging]
const editing = (store: CanvasStore, rows: readonly Row[]) =>
  rows.map(([label, icon, how]) => ({ label, icon, run: () => void onPicked(store, how) }))
const aligns =
  (how: Alignment): Arranging =>
  (canvas, ids) =>
    aligned(canvas, ids, how)
const spreads =
  (axis: 'x' | 'y'): Arranging =>
  (canvas, ids) =>
    distributed(canvas, ids, axis)
const arrows =
  (from: boolean, to: boolean): Arranging =>
  (canvas, ids) =>
    withEnds(canvas, ids, from, to)
const ORDERS: readonly Row[] = [
  ['Bring to front', BringToFront, ordersTo('front')],
  ['Bring forward', ArrowUp, ordersTo('forward')],
  ['Send backward', ArrowDown, ordersTo('backward')],
  ['Send to back', SendToBack, ordersTo('back')],
]
const ALIGNS: readonly Row[] = [
  ['Align left', AlignStartVertical, aligns('left')],
  ['Align centre', AlignCenterVertical, aligns('centre')],
  ['Align right', AlignEndVertical, aligns('right')],
  ['Align top', AlignStartHorizontal, aligns('top')],
  ['Align middle', AlignCenterHorizontal, aligns('middle')],
  ['Align bottom', AlignEndHorizontal, aligns('bottom')],
]
const SPREADS: readonly Row[] = [
  ['Spread across', AlignHorizontalSpaceAround, spreads('x')],
  ['Spread down', AlignVerticalSpaceAround, spreads('y')],
]
const ARROWS: readonly Row[] = [
  ['Arrow at the end', MoveRight, arrows(false, true)],
  ['Arrow at the start', MoveLeft, arrows(true, false)],
  ['Arrows at both ends', MoveHorizontal, arrows(true, true)],
  ['No arrows', Minus, arrows(false, false)],
]
export function canvasMenu(store: CanvasStore, at: Point, view: MenuView): MenuEntry[] {
  const { locked, narrowed } = view
  const chosen = store.pickedSet
  const picked = chosen.size > 0
  const cards = picked ? store.canvas.nodes.filter((node) => chosen.has(node.id)) : []
  const alone = store.picked.length > 1 ? undefined : cards[0]
  const onFrame = cards.some((node) => node.type === 'group')
  const arranging = sections(
    editing(store, ORDERS),
    store.picked.length > 1 && editing(store, ALIGNS),
    store.picked.length > 2 && editing(store, SPREADS),
  )
  const putting = (tool: PutTool) => () => void put(store, tool, at)
  const lock = (ids: readonly string[], on: boolean) => () => void store.edit((canvas) => locking(canvas, ids, on))
  return sections(
    locked && [{ label: 'Unlock', icon: LockOpen, run: lock([locked], false) }],
    view.bare && [
      { label: 'Card', icon: StickyNote, run: putting('text') },
      { label: 'Note', icon: FileText, run: putting('file') },
      { label: 'Picture', icon: Image, run: putting('picture') },
      { label: 'Link', icon: Link, run: putting('link') },
      { label: 'Frame', icon: Frame, run: putting('group') },
    ],
    picked && [
      !(view.onBar && copiesOnBar(alone?.type === 'text')) && {
        label: 'Duplicate',
        icon: CopyPlus,
        hint: shortcuts.hint('canvas.duplicate'),
        run: () => run.duplicate(store),
      },
      !view.onBar && { label: 'Delete', icon: Trash2, danger: true, run: () => run.remove(store) },
      alone?.type === 'text' && {
        label: 'Turn into a note',
        icon: FileDown,
        run: () => void run.toNote(store, view.path),
      },
      cropRow(store, alone, view),
      { label: 'Group', icon: Group, run: () => run.group(store) },
      onFrame && { label: 'Ungroup', icon: Ungroup, run: () => run.ungroup(store) },
      cards.length > 0 && { label: 'Lock', icon: LOCK_MARK, run: lock(store.picked, true) },
      {
        label: 'Arrange',
        icon: Layers,
        more: () => Promise.resolve(arranging),
        run: () => view.again(arranging, 'Arrange'),
      },
    ],
    picked && store.canvas.edges.some((edge) => chosen.has(edge.id)) && editing(store, ARROWS),
    [
      { label: 'Find on the canvas', icon: Search, run: view.onfind },
      { label: 'Fit the canvas', icon: Maximize, run: () => store.fit(view.width, view.height) },
      turnOf(store.camera) !== 0 && { label: 'Turn upright', icon: RotateCcw, run: () => void upright(store, view) },
      picked && { label: 'Zoom to what is picked', icon: ZoomIn, run: () => store.frame(view.width, view.height) },
      (picked || narrowed) && {
        label: narrowed ? 'Show the whole canvas' : 'Narrow to what is picked',
        icon: narrowed ? Expand : Focus,
        run: view.onnarrow,
      },
    ],
    [
      { label: 'Export as PNG', icon: Download, run: () => exportAs(store, view, 'png') },
      { label: 'Export as SVG', icon: Download, run: () => exportAs(store, view, 'svg') },
      { label: 'Export as PDF', icon: Download, run: () => exportAs(store, view, 'pdf') },
    ],
  )
}
function cropRow(store: CanvasStore, card: CanvasNode | undefined, view: MenuView): MenuItem | false {
  const { path } = view
  if (store.readOnly || !path || card?.type !== 'file') return false
  const drawn = view.drawn(card.id)
  return (
    croppable(card.file, drawn) && { label: 'Crop', icon: Crop, run: () => void run.crop(store, card, drawn, path) }
  )
}
const EXPORTS = { png: exportCanvasPng, svg: exportCanvasSvg, pdf: exportCanvasPdf }
function exportAs(store: CanvasStore, view: MenuView, how: keyof typeof EXPORTS) {
  const { palette, name, trusted } = view
  const at = () => ({ canvas: store.canvas, root: canvasRoot(store), palette, name, trusted, reach: EVERYWHERE })
  busy.start('Exporting', () => EXPORTS[how]({ ...at(), path: placeOf(store.note) }, undefined), `export-${how}`)
}
