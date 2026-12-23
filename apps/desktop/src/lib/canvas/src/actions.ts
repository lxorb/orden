import { EVERYWHERE } from '@orden/contracts'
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
  exportCanvasPdf,
  exportCanvasPng,
  exportCanvasSvg,
  facingSide,
  GRID,
  growsWithWords,
  grouped,
  INK_STYLES,
  locking,
  movedBy,
  nodeAt,
  type Palette,
  pasted,
  placedAt,
  type Point,
  reattached,
  rectBetween,
  removed,
  rubbedOut,
  snapped,
  strokeBox,
  strokesInLasso,
  tidied,
  type TextNode,
  ungrouped,
  withCropped,
  withEnds,
  withGroup,
  withLabel,
  withNode,
  withShape,
  withStroke,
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
import type { Hit, PendingStroke, PutTool, Tool } from './pointer'
import { CanvasStore } from './store.svelte'
import { tools } from './tools.svelte'
import type { NoteDoc } from '../../documents/src/api'
import { pageLock } from '../../page-lock/src/api'
import { LOCK_MARK } from '../../sharing/src/api'
import { NOTCH, turned, turnOf } from '../../camera/src/api'
import { type Keystroke, DIVIDER, type MenuEntry, prompt, busy } from '../../ui-kit/src/api'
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
import { drawScale, loading, PDF_TO_CSS, pdfjs } from '../../pdf/src/api'
import { croppable, cropPicture } from '../../picture-crop/src/api'

const NUDGE = 1
export const LEAST_TEXT = GRID * 2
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
  reattach(store: CanvasStore, edge: string, end: 'from' | 'to', to: string) {
    store.edit((canvas) => reattached(canvas, edge, end, to))
  },
  shape(store: CanvasStore, shape: Shape, from: Point, to: Point, colour: string) {
    const made = store.make((canvas) => withShape(canvas, shape, from, to, colour === 'ink' ? undefined : colour))
    if (made) store.pick(made.id)
  },
  group(store: CanvasStore) {
    if (store.picked.length < 1) return
    const made = store.make((canvas) => grouped(canvas, store.picked))
    if (made?.id) store.pick(made.id)
  },
  lock(store: CanvasStore) {
    store.edit((canvas) => locking(canvas, store.picked, true))
    store.pickAll(store.picked)
  },
  unlock(store: CanvasStore, id: string) {
    store.edit((canvas) => locking(canvas, [id], false))
  },
  ungroup(store: CanvasStore) {
    const made = store.make((canvas) => ungrouped(canvas, store.picked))
    if (made?.ids.length) store.pickAll(made.ids)
  },
  leaveCopy(store: CanvasStore, run: string) {
    if (store.picked.length) store.edit((canvas) => copied(canvas, store.picked, 0, 0).canvas, run)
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
    store.edit((canvas) => withStroke(canvas, tidied(stroke, store.camera.scale)))
  },
  eraseAll(store: CanvasStore) {
    store.edit((canvas) => (canvas.ink.length ? { ...canvas, ink: [] } : canvas))
  },
  rub(store: CanvasStore, ats: readonly Point[], reach: number, run?: string) {
    store.edit((canvas) => rubbedOut(canvas, ats, reach, true), run)
  },
  cut(store: CanvasStore, ats: readonly Point[], reach: number, run?: string) {
    store.edit((canvas) => rubbedOut(canvas, ats, reach, false), run)
  },
  lasso(store: CanvasStore, points: readonly Point[], partly = false, cards = false) {
    const ink = strokesInLasso(store.canvas.ink, points, partly)
    if (!cards) {
      store.pickAll(ink)
      return
    }
    store.pickAll([...cardsInLasso(store.canvas.nodes, points, partly), ...ink])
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
  nudge(store: CanvasStore, dx: number, dy: number) {
    if (!store.picked.length) return
    store.edit((canvas) => movedBy(canvas, store.picked, dx, dy))
  },
  align(store: CanvasStore, how: Alignment) {
    store.edit((canvas) => aligned(canvas, store.picked, how))
  },
  distribute(store: CanvasStore, axis: 'x' | 'y') {
    store.edit((canvas) => distributed(canvas, store.picked, axis))
  },
  order(store: CanvasStore, how: Order) {
    store.edit((canvas) => ordered(canvas, store.picked, how))
  },
  colour(store: CanvasStore, colour: string | null) {
    if (!store.picked.length) return
    store.edit((canvas) => coloured(canvas, store.picked, colour))
  },
  ends(store: CanvasStore, from: boolean, to: boolean) {
    store.edit((canvas) => withEnds(canvas, store.picked, from, to))
  },
  paste(store: CanvasStore, incoming: Canvas, text: string, at: Point, bare = false) {
    if (incoming.nodes.length || incoming.ink.length) {
      const box = bounds([...incoming.nodes, ...incoming.ink.map(strokeBox)])
      const dx = box ? Math.round(at.x - box.x - box.width / 2) : 0
      const dy = box ? Math.round(at.y - box.y - box.height / 2) : 0
      const made = store.make((canvas) => pasted(canvas, incoming, dx, dy))
      if (made) store.pickAll(made.ids)
      return
    }
    if (/^[a-z][a-z\d+.-]*:\/\/\S*$/i.test(text)) {
      putCard(store, linkCard(text, placedAt(at, DEFAULT_WIDTH, GRID * 4)))
    } else if (bare) {
      putCard(store, { ...wordsAt(at), id: freshId(), type: 'text', text, bare: true })
    } else {
      putText(store, text, placedAt(at, DEFAULT_WIDTH, DEFAULT_HEIGHT))
    }
  },
  dropPaths: placing(async (store, paths: readonly string[], at: Point) => {
    const root = canvasRoot(store)
    if (!root) return []
    const inside = paths.flatMap((path) => {
      const file = withinSpace(root, path)
      return file ? [{ path, file }] : []
    })
    const sizes = await Promise.all(
      inside.map(({ path, file }) =>
        isPicturePath(file)
          ? fileBytes(path)
              .then((bytes) => pictureSize(new Blob([bytes as Uint8Array<ArrayBuffer>])))
              .catch(() => ownSize('picture'))
          : /\.pdf$/i.test(file)
            ? paperSize(path).catch(() => ownSize('file'))
            : Promise.resolve(ownSize('file')),
      ),
    )
    let below: number | null = null
    return inside.map(({ file }, index) => {
      const size = sizes[index] ?? ownSize('file')
      const spot = placedAt(at, size.width, size.height)
      const box: Box = below === null ? spot : { ...spot, y: snapped(below) }
      below = box.y + box.height + GRID
      return fileCard(file, box)
    })
  }),
  dropFiles(store: CanvasStore, files: readonly File[], at: Point): Promise<void> {
    return workspace.whileHeld(store.note, async () => {
      const all: CanvasNode[] = []
      for (const file of files) {
        const last = bounds(all.slice(-1))
        const spot = (width: number, height: number): Box => {
          const box = placedAt(at, width, height)
          return last ? { ...box, y: snapped(last.y + last.height + GRID) } : box
        }
        const made = await (isPdfFile(file) ? run.dropPdf(store, file, spot) : run.dropImage(store, file, spot)).catch(
          (error: unknown) => {
            busy.failed(`${file.name}: ${error instanceof Error ? error.message : String(error)}`)
            return []
          },
        )
        all.push(...made)
      }
      pickOn(store.note, all)
    })
  },
  dropImage: placing(async (store, file: File, where: Spot) => {
    if (store.readOnly) return []
    const label = 'Storing the image'
    const notePath = store.path ?? (await workspace.savedFirst(store.tab))
    const stored = await busy
      .run(label, () => storeImage(file, notePath))
      .catch((error: unknown) => {
        busy.failed(`${label}: ${error instanceof Error ? error.message : String(error)}`)
        return null
      })
    if (!stored) return []
    const relative = storedFile(store, notePath, stored)
    if (!relative) return []
    const size = await pictureSize(file)
    return [fileCard(relative, spotted(where, size.width, size.height))]
  }),
  crop(store: CanvasStore, card: { id: string; file: string }, drawn: HTMLImageElement, path: string) {
    return cropPicture(drawn, path, (stored, size) => {
      const file = storedFile(store, path, stored)
      return file !== null && takes(store.note) && change(store.note, (canvas) => withCropped(canvas, card, file, size))
    })
  },
  dropPdf: placing(async (store, file: File, where: Spot) => {
    if (store.readOnly) return []
    const bytes = new Uint8Array(await file.arrayBuffer())
    const library = await pdfjs()
    const task = loading(library, bytes)
    try {
      const doc = await task.promise.catch(() => null)
      if (!doc?.numPages) {
        busy.failed('That file could not be read')
        return []
      }
      const mode = await prompt.choose({
        title: 'Import PDF',
        detail: 'Choose how to add the pages to the canvas.',
        options: [
          { id: 'single', label: 'Single page', primary: true },
          { id: 'all', label: 'All pages' },
        ],
      })
      if (!mode) return []
      let pages: number[]
      if (mode === 'single') {
        const selected =
          doc.numPages === 1
            ? '1'
            : await prompt.find({
                title: 'Choose a page',
                placeholder: 'Search',
                options: Array.from({ length: doc.numPages }, (_, index) => ({
                  id: String(index + 1),
                  label: `Page ${index + 1}`,
                })),
              })
        if (!selected) return []
        pages = [Number(selected)]
      } else {
        pages = Array.from({ length: doc.numPages }, (_, index) => index + 1)
      }
      const notePath = store.path ?? (await workspace.savedFirst(store.tab))
      const root = canvasRoot(store)
      if (!root) return []
      const made: CanvasNode[] = []
      let below: number | null = null
      const label = 'Import PDF'
      try {
        await busy.run(label, async () => {
          for (const number of pages) {
            const page = await doc.getPage(number)
            const natural = page.getViewport({ scale: PDF_TO_CSS })
            const scale = drawScale(natural.width, natural.height, 2)
            const viewport = page.getViewport({ scale: PDF_TO_CSS * scale })
            const canvas = document.createElement('canvas')
            canvas.width = Math.max(1, Math.round(viewport.width))
            canvas.height = Math.max(1, Math.round(viewport.height))
            const context = canvas.getContext('2d')
            if (!context) {
              page.cleanup()
              continue
            }
            await page.render({ canvas, canvasContext: context, viewport }).promise
            page.cleanup()
            const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
            if (!blob) continue
            const image = new File([blob], `${file.name.replace(/\.pdf$/i, '')}-page-${number}.png`, {
              type: 'image/png',
            })
            const stored = await storeImage(image, notePath)
            if (!stored) continue
            const relative = accountAddress(stored) ?? (notePath && spaceRelative(root, notePath, stored))
            if (!relative) continue
            const width = Math.round(natural.width)
            const height = Math.round(natural.height)
            const spot = spotted(where, width, height)
            const box = below === null ? spot : { ...spot, y: snapped(below) }
            made.push(fileCard(relative, box))
            below = box.y + height + GRID
          }
        })
      } catch (error) {
        busy.failed(`${label}: ${error instanceof Error ? error.message : String(error)}`)
      }
      return made
    } finally {
      await task.destroy().catch(() => undefined)
    }
  }),
  async open(store: CanvasStore, hit: Hit, at: Point) {
    if (hit.edge) {
      await askLabel(store, hit.edge)
      return
    }
    const node = hit.node ? store.canvas.nodes.find((one) => one.id === hit.node) : null
    if (!node) {
      putText(store, '', placedAt(at, DEFAULT_WIDTH, DEFAULT_HEIGHT), true)
      return
    }
    switch (node.type) {
      case 'text':
        if (store.readOnly) break
        store.pick(node.id)
        store.editing = node.id
        break
      case 'group':
        await askLabel(store, node.id)
        break
      case 'link':
        openHref(typedAddress(node.url) ?? node.url)
        break
      case 'file': {
        if (/^https?:\/\//i.test(node.file)) {
          openHref(node.file)
          break
        }
        const root = canvasRoot(store)
        if (root) await workspace.openEntry(insideSpace(root, node.file))
        break
      }
      case 'shape':
        if (store.readOnly) break
        store.pick(node.id)
        store.editing = node.id
        break
      case 'page':
        break
    }
  },
  async toNote(store: CanvasStore, canvasPath: string | null) {
    const id = store.picked[0]
    const node = store.canvas.nodes.find((one) => one.id === id)
    if (node?.type !== 'text' || !node.text.trim()) return
    const root = canvasRoot(store)
    const folder = canvasPath === null ? root : folderOf(canvasPath)
    await later(store, async () => {
      const path = await workspace.noteFrom(node.text, folder ?? undefined)
      if (!path || !root) return null
      return (canvas) => ({
        ...canvas,
        nodes: canvas.nodes.map((one) =>
          one.id === node.id && one.type === 'text' && one.text === node.text
            ? {
                id: one.id,
                type: 'file',
                x: one.x,
                y: one.y,
                width: one.width,
                height: one.height,
                file: relativeTo(root, path),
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
    if (shortcuts.pressed('canvas.delete', event) || shortcuts.pressed('canvas.delete.alt', event)) {
      if (!store.picked.length) return false
      run.remove(store)
      return true
    }
    for (const [id, act] of ACTS) {
      if (!shortcuts.pressed(id, event)) continue
      return act(store, view) !== false
    }
    return false
  },
}
export function nudged(store: CanvasStore, event: KeyboardEvent): boolean {
  const step = event.shiftKey ? GRID : NUDGE
  const arrow = { ...keystroke(event), shiftKey: false }
  const nudge = store.picked.length ? NUDGES.find(([id]) => shortcuts.pressed(id, arrow)) : undefined
  if (nudge) run.nudge(store, nudge[1] * step, nudge[2] * step)
  return nudge !== undefined
}
export const toolPressed = (event: KeyboardEvent): Tool | null =>
  TOOL_KEYS.find(([id]) => shortcuts.pressed(id, event))?.[1] ?? null
const TOOL_KEYS: readonly (readonly [string, Tool])[] = [
  ['canvas.tool.select', 'select'],
  ['canvas.tool.hand', 'hand'],
  ['canvas.tool.draw', 'draw'],
  ['canvas.tool.erase', 'erase'],
  ['canvas.tool.lasso', 'lasso'],
  ['canvas.tool.text', 'text'],
  ['canvas.tool.words', 'words'],
  ['canvas.tool.file', 'file'],
  ['canvas.tool.picture', 'picture'],
  ['canvas.tool.link', 'link'],
  ['canvas.tool.group', 'group'],
  ['canvas.tool.rect', 'rect'],
  ['canvas.tool.ellipse', 'ellipse'],
  ['canvas.tool.rhombus', 'rhombus'],
  ['canvas.tool.triangle', 'triangle'],
  ['canvas.tool.line', 'line'],
  ['canvas.tool.arrow', 'arrow'],
  ['canvas.tool.elbow', 'elbow'],
]
const keystroke = (event: KeyboardEvent): Keystroke => ({
  key: event.key,
  code: event.code,
  ctrlKey: event.ctrlKey,
  metaKey: event.metaKey,
  altKey: event.altKey,
  shiftKey: event.shiftKey,
  isComposing: event.isComposing,
})
const NUDGES: readonly (readonly [string, number, number])[] = [
  ['canvas.nudge.left', -1, 0],
  ['canvas.nudge.right', 1, 0],
  ['canvas.nudge.up', 0, -1],
  ['canvas.nudge.down', 0, 1],
]
const ACTS: readonly (readonly [string, (store: CanvasStore, view: KeyView) => unknown])[] = [
  ['canvas.duplicate', (store) => run.duplicate(store)],
  ['canvas.write', (store) => run.write(store)],
  ['canvas.group', (store) => run.group(store)],
  ['canvas.ungroup', (store) => run.ungroup(store)],
  ['canvas.fit', (store, view) => store.fit(view.width, view.height)],
  ['canvas.zoom.in', (store, view) => zoomedBy(store, view, NOTCH)],
  ['canvas.zoom.out', (store, view) => zoomedBy(store, view, 1 / NOTCH)],
  ['canvas.zoom.actual', (store, view) => actualSize(store, view)],
  ['canvas.upright', (store, view) => upright(store, view)],
  ['canvas.frame', (store, view) => store.frame(view.width, view.height)],
  ['canvas.find', (_store, view) => view.onfind()],
  ['canvas.front', (store) => run.order(store, 'front')],
  ['canvas.forward', (store) => run.order(store, 'forward')],
  ['canvas.back', (store) => run.order(store, 'back')],
  ['canvas.backward', (store) => run.order(store, 'backward')],
]
function upright(store: CanvasStore, view: { width: number; height: number }): boolean {
  const turn = turnOf(store.camera)
  if (!turn) return false
  const { width, height } = view
  store.camera = turned(store.camera, width, height, width / 2, height / 2, -turn)
  return true
}
export function actualSize(store: CanvasStore, view: { width: number; height: number }) {
  const { width, height } = view
  store.zoomToward({ x: width / 2, y: height / 2, width, height }, 1 / store.zoomGoal())
}
function zoomedBy(store: CanvasStore, view: KeyView, by: number) {
  const { width, height } = view
  store.zoomToward({ x: width / 2, y: height / 2, width, height }, by)
}
export interface KeyView {
  width: number
  height: number
  path: string | null
  name: string
  palette: Palette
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
const takes = (note: NoteDoc): boolean =>
  workspace.documents.includes(note) &&
  pageLock.editable(note) &&
  (note.shared === null || workspace.tabs.some((tab) => tab.note === note))
const change = (note: NoteDoc, how: (canvas: Canvas) => Canvas): boolean =>
  CanvasStore.change(note, workspace.tabs, how)
const pickOn = (note: NoteDoc, cards: readonly CanvasNode[]) => {
  if (cards.length) CanvasStore.drawing(note, workspace.tabs)?.pickAll(cards.map((card) => card.id))
}
function later({ note }: CanvasStore, work: () => Promise<((canvas: Canvas) => Canvas) | null>): Promise<boolean> {
  return workspace.whileHeld(note, async () => {
    const how = await work()
    if (!how) return false
    if (takes(note)) return change(note, how)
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
function putCard(store: CanvasStore, card: CanvasNode) {
  store.edit((canvas) => withNode(canvas, card))
  store.pick(card.id)
}
function putText(store: CanvasStore, text: string, box: Box, writing = false) {
  if (store.readOnly) return
  if (writing) begin(store, { ...box, id: freshId(), type: 'text', text })
  else putCard(store, { ...box, id: freshId(), type: 'text', text })
}
function begin(store: CanvasStore, node: TextNode) {
  store.place(node)
  keepTheCaret()
}
export function putWords(store: CanvasStore, box: Box) {
  if (store.readOnly) return
  const width = Math.max(LEAST_TEXT, box.width)
  begin(store, { ...box, width, id: freshId(), type: 'text', text: '', bare: true })
  tools.choose('select')
}
export function writeText(store: CanvasStore, at: Point, screen: Point) {
  const texts = store.canvas.nodes.filter((node) => growsWithWords(node) && !node.locked)
  const under = nodeAt(texts, at, 0)
  if (under && !store.readOnly) {
    run.writeAt(store, under.id, screen)
    tools.choose('select')
  } else putWords(store, wordsAt(at))
}
type Spot = Point | Box | ((width: number, height: number) => Box)
function spotted(where: Spot, width: number, height: number): Box {
  if (typeof where === 'function') return where(width, height)
  return 'width' in where ? where : placedAt(where, width, height)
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
    const answer = await prompt.ask({ title: 'Name this', value: was, confirmLabel: 'Save' })
    return answer === null ? null : (canvas) => withLabel(canvas, id, answer)
  })
}
export async function pictureSize(file: Blob): Promise<{ width: number; height: number }> {
  const own = ownSize('picture')
  if (typeof createImageBitmap !== 'function') return own
  const drawn = await createImageBitmap(file).catch(() => null)
  if (!drawn) return own
  const { width, height } = drawn
  drawn.close()
  if (!width || !height) return own
  return ownShape(width, height)
}
function ownShape(width: number, height: number): { width: number; height: number } {
  const own = ownSize('picture')
  const longest = Math.max(width, height)
  const scale = Math.min(own.width / longest, Math.max(1, (GRID * 4) / longest))
  return {
    width: Math.max(GRID, Math.round(width * scale)),
    height: Math.max(GRID, Math.round(height * scale)),
  }
}
async function paperSize(path: string): Promise<{ width: number; height: number }> {
  const bytes = await fileBytes(path)
  const library = await pdfjs()
  const task = loading(library, bytes)
  try {
    const page = await (await task.promise).getPage(1)
    const { width, height } = page.getViewport({ scale: 1 })
    return width > 0 && height > 0 ? ownShape(width, height) : ownSize('file')
  } finally {
    await task.destroy().catch(() => undefined)
  }
}
function ownSize(tool: PutTool): { width: number; height: number } {
  if (isShape(tool)) return { width: GRID * 6, height: GRID * 4 }
  switch (tool) {
    case 'text':
      return { width: DEFAULT_WIDTH, height: DEFAULT_HEIGHT }
    case 'words':
      return { width: GRID * 12, height: GRID * 2 }
    case 'file':
      return { width: DEFAULT_WIDTH, height: GRID * 9 }
    case 'picture':
      return { width: GRID * 16, height: Math.round(GRID * 16 * 0.7) }
    case 'link':
      return { width: DEFAULT_WIDTH, height: GRID * 4 }
    case 'group':
      return { width: GRID * 20, height: GRID * 12 }
  }
}
export interface Putting {
  colour: string
}
const canvasRoot = (store: CanvasStore): string | null => workspace.rootHolding(store.path)
function storedFile(store: CanvasStore, notePath: string | null, stored: string): string | null {
  const root = canvasRoot(store)
  return accountAddress(stored) ?? (root && notePath ? spaceRelative(root, notePath, stored) : stored)
}
export async function place(store: CanvasStore, tool: PutTool, at: Point, putting: Putting) {
  const size = ownSize(tool)
  await putDown(store, tool, placedAt(at, size.width, size.height), putting)
}
function wordsAt(at: Point): Box {
  const { width, height } = ownSize('words')
  return { x: Math.round(at.x), y: Math.round(at.y - height / 2), width, height }
}
export async function pull(store: CanvasStore, tool: PutTool, from: Point, to: Point, putting: Putting) {
  await putDown(store, tool, rectBetween(from, to), putting, from, to)
}
async function putDown(store: CanvasStore, tool: PutTool, box: Box, putting: Putting, from?: Point, to?: Point) {
  if (store.readOnly) return
  if (isShape(tool)) {
    const corner = from ?? { x: box.x, y: box.y }
    const other = to ?? { x: box.x + box.width, y: box.y + box.height }
    run.shape(store, tool, corner, other, putting.colour)
    return
  }
  switch (tool) {
    case 'text':
      putText(store, '', box, true)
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
        const url = await prompt.ask({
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
        const chosen = await prompt.find({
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
export interface MenuView extends KeyView {
  narrowed: boolean
  onnarrow: () => void
  trusted: boolean
  bare: boolean
  again: (rows: MenuEntry[], title: string) => void
  drawn: (id: string) => HTMLImageElement | null
  locked: string | null
}
const sections = (...groups: readonly MenuEntry[][]): MenuEntry[] =>
  groups.filter((one) => one.length).flatMap((one, index) => (index ? [DIVIDER, ...one] : one))
export function canvasMenu(store: CanvasStore, at: Point, view: MenuView): MenuEntry[] {
  const picked = store.picked.length > 0
  const several = store.picked.length > 1
  const many = store.picked.length > 2
  const chosen = new Set(store.picked)
  const onEdge = picked && store.canvas.edges.some((edge) => chosen.has(edge.id))
  const cards = picked ? store.canvas.nodes.filter((node) => chosen.has(node.id)) : []
  const alone = several ? undefined : cards[0]
  const onCard = alone?.type === 'text'
  const onFrame = cards.some((node) => node.type === 'group')
  const onNode = cards.length > 0
  const locked = view.locked
  const putting = { colour: tools.colour }
  const arranging = arrangeRows(store, several, many)
  return sections(
    locked ? [{ label: 'Unlock', icon: LockOpen, run: () => run.unlock(store, locked) }] : [],
    view.bare
      ? [
          { label: 'Card', icon: StickyNote, run: () => void place(store, 'text', at, putting) },
          { label: 'Note', icon: FileText, run: () => void place(store, 'file', at, putting) },
          { label: 'Picture', icon: Image, run: () => void place(store, 'picture', at, putting) },
          { label: 'Link', icon: Link, run: () => void place(store, 'link', at, putting) },
          { label: 'Frame', icon: Frame, run: () => void place(store, 'group', at, putting) },
        ]
      : [],
    picked
      ? [
          { label: 'Duplicate', icon: CopyPlus, run: () => run.duplicate(store) },
          { label: 'Delete', icon: Trash2, danger: true, run: () => run.remove(store) },
          ...(onCard
            ? [{ label: 'Turn into a note', icon: FileDown, run: () => void run.toNote(store, view.path) }]
            : []),
          ...cropRows(store, alone, view),
          { label: 'Group', icon: Group, run: () => run.group(store) },
          ...(onFrame ? [{ label: 'Ungroup', icon: Ungroup, run: () => run.ungroup(store) }] : []),
          ...(onNode ? [{ label: 'Lock', icon: LOCK_MARK, run: () => run.lock(store) }] : []),
          {
            label: 'Arrange',
            icon: Layers,
            more: () => Promise.resolve(arranging),
            run: () => view.again(arranging, 'Arrange'),
          },
        ]
      : [],
    onEdge
      ? [
          { label: 'Arrow at the end', icon: MoveRight, run: () => run.ends(store, false, true) },
          { label: 'Arrow at the start', icon: MoveLeft, run: () => run.ends(store, true, false) },
          { label: 'Arrows at both ends', icon: MoveHorizontal, run: () => run.ends(store, true, true) },
          { label: 'No arrows', icon: Minus, run: () => run.ends(store, false, false) },
        ]
      : [],
    [
      { label: 'Find on the canvas', icon: Search, run: view.onfind },
      { label: 'Fit the canvas', icon: Maximize, run: () => store.fit(view.width, view.height) },
      ...(turnOf(store.camera)
        ? [{ label: 'Turn upright', icon: RotateCcw, run: () => void upright(store, view) }]
        : []),
      ...(picked
        ? [
            {
              label: 'Zoom to what is picked',
              icon: ZoomIn,
              run: () => store.frame(view.width, view.height),
            },
          ]
        : []),
      ...(picked || view.narrowed
        ? [
            {
              label: view.narrowed ? 'Show the whole canvas' : 'Narrow to what is picked',
              icon: view.narrowed ? Expand : Focus,
              run: view.onnarrow,
            },
          ]
        : []),
    ],
    [
      { label: 'Export as PNG', icon: Download, run: () => exportAs(store, view, 'png') },
      { label: 'Export as SVG', icon: Download, run: () => exportAs(store, view, 'svg') },
      { label: 'Export as PDF', icon: Download, run: () => exportAs(store, view, 'pdf') },
    ],
  )
}
function cropRows(store: CanvasStore, card: CanvasNode | undefined, view: MenuView): MenuEntry[] {
  const { path } = view
  if (store.readOnly || !path || card?.type !== 'file') return []
  const drawn = view.drawn(card.id)
  return croppable(card.file, drawn)
    ? [{ label: 'Crop', icon: Crop, run: () => void run.crop(store, card, drawn, path) }]
    : []
}
const arrangeRows = (store: CanvasStore, several: boolean, many: boolean): MenuEntry[] =>
  sections(
    [
      { label: 'Bring to front', icon: BringToFront, run: () => run.order(store, 'front') },
      { label: 'Bring forward', icon: ArrowUp, run: () => run.order(store, 'forward') },
      { label: 'Send backward', icon: ArrowDown, run: () => run.order(store, 'backward') },
      { label: 'Send to back', icon: SendToBack, run: () => run.order(store, 'back') },
    ],
    several
      ? [
          { label: 'Align left', icon: AlignStartVertical, run: () => run.align(store, 'left') },
          { label: 'Align centre', icon: AlignCenterVertical, run: () => run.align(store, 'centre') },
          { label: 'Align right', icon: AlignEndVertical, run: () => run.align(store, 'right') },
          { label: 'Align top', icon: AlignStartHorizontal, run: () => run.align(store, 'top') },
          { label: 'Align middle', icon: AlignCenterHorizontal, run: () => run.align(store, 'middle') },
          { label: 'Align bottom', icon: AlignEndHorizontal, run: () => run.align(store, 'bottom') },
        ]
      : [],
    many
      ? [
          { label: 'Spread across', icon: AlignHorizontalSpaceAround, run: () => run.distribute(store, 'x') },
          { label: 'Spread down', icon: AlignVerticalSpaceAround, run: () => run.distribute(store, 'y') },
        ]
      : [],
  )
function exportAs(store: CanvasStore, view: MenuView, how: 'png' | 'svg' | 'pdf') {
  busy.start('Exporting', () => exporting(store, view, how), `export-${how}`)
}
async function exporting(store: CanvasStore, view: MenuView, how: 'png' | 'svg' | 'pdf') {
  const drawing = {
    canvas: store.canvas,
    palette: view.palette,
    path: view.path,
    root: canvasRoot(store),
    name: view.name,
    trusted: view.trusted,
    reach: EVERYWHERE,
  }
  if (how === 'png') await exportCanvasPng(drawing, undefined)
  else if (how === 'svg') await exportCanvasSvg(drawing, undefined)
  else await exportCanvasPdf(drawing, undefined)
}
