import { shownPath } from '@orden/markdown/shown'
import { type Canvas, readCanvas as parse, writeCanvas } from '@orden/markdown/canvas'
import { stamped } from '@orden/markdown/canvas-stamp'
import { isRecord, type Reached } from '../../platform/src/api'
import { type NoteDoc } from '../../documents/src/api'
import { markOwn } from './own-mark'
import { fileChanged, Writing } from './written'
import { workspace } from '../../workspace/src/api'
import { isPagesTarget, isPlaneTarget } from '@orden/markdown/links'
import {
  byPath,
  type Call,
  docSource,
  done,
  inTime,
  maybe,
  namedTab,
  need,
  onDisk,
  permitted,
  placeOf,
  sharedSource,
  tabsOwnSpace,
  tabWithId,
} from '../../agent-verbs/src/api'
import {
  agentReach,
  judged,
  judgedForWriting,
  type Place,
  readable as guarded,
  Refused,
  wordsAt,
} from '../../reader-verbs/src/api'
import { applied, readable, withPicture } from './canvas-ops'
import { givenPicture, kept, nothingCarried, pictureNotes, placeAsked, sidesAsked } from './pictures'
import { readablePages } from './pages-ops'
import { readsOf, sizesOf } from './pages-read'
import { pagesAsked } from './pdf-text'
import { pagesOf } from '@orden/markdown/pages'
import { kindsWhere } from '../../tab-kinds/src/api'

interface Target {
  place: Place
  relative: string
  path: string | null
  file: Reached | Writing | null
  draft: NoteDoc | null
}
async function canvasOf(call: Call, writing: boolean): Promise<Target> {
  if (maybe(call, 'tab') !== null) return canvasInTab(call, writing)
  const place = placeOf(call)
  const relative = (writing ? judgedForWriting : judged)(place, need(call, 'path'))
  if (!isPlaneTarget(relative)) {
    throw new Refused('bad_arguments', `${relative} is not a canvas or a notebook`)
  }
  const path = onDisk(place, relative)
  const file = await (writing ? Writing.of(call, { place, relative }) : guarded(call, path, relative))
  return { place, relative, path, file, draft: null }
}
const PLANES = kindsWhere((one) => one.plane)
async function canvasInTab(call: Call, writing: boolean): Promise<Target> {
  const { tab, place, relative } = namedTab(call, PLANES, 'a canvas or notebook')
  if (relative !== null) return canvasOf(byPath(call, place, relative), writing)
  if (tab.path !== null) throw new Refused('by_hand', `tab ${tab.id} is outside every space`)
  if (tab.note.shared !== null) {
    throw new Refused('by_hand', `tab ${tab.id} is a canvas somebody shared, kept by its room`)
  }
  tabsOwnSpace(call, tab, place)
  return { place, relative: '', path: null, file: null, draft: tab.note }
}
function openAs(target: Target): NoteDoc | null {
  return target.draft ?? (target.path === null ? null : workspace.documentAt(target.path))
}
async function drawnAt(target: Target) {
  const open = openAs(target)
  if (!open) return null
  const { CanvasStore } = await import('../../canvas/src/api')
  return CanvasStore.drawing(open, workspace.tabs)
}
async function canvasAt(target: Target): Promise<Canvas> {
  const drawn = await drawnAt(target)
  if (drawn) return drawn.canvas
  const open = openAs(target)
  if (open) return parse(open.text)
  const reached = target.file instanceof Writing ? target.file.judged.reached : target.file
  const words = reached === null ? null : await wordsAt(reached, target.relative)
  if (words === null) throw new Refused('no_such_file', 'there is no canvas there')
  return parse(words)
}
function isPages(target: Target): boolean {
  return target.draft ? target.draft.kind === 'pages' : isPagesTarget(target.relative)
}
function nameOf(target: Target, call: Call): string {
  return target.relative || `tab ${maybe(call, 'tab') ?? ''}`
}
const sourceOf = ({ draft, place, relative }: Target) => (draft ? docSource(draft) : sharedSource(place, relative))
const FIELDS_AT_ONCE = 20
const standsAt = ({ place, relative }: Target) => onDisk(place, relative || 'Untitled')
function paperPlace(target: Target, call: Call) {
  return { note: standsAt(target), root: target.place.space.root, reach: agentReach(call) }
}
async function pageReads(target: Target, canvas: Canvas, numbers: string | null, call: Call) {
  const pages = pagesOf(canvas)
  const asked = new Set(pagesAsked(numbers ?? `1-${FIELDS_AT_ONCE}`, pages.length))
  return readsOf(
    pages.filter((_, at) => asked.has(at + 1)),
    paperPlace(target, call),
  )
}
export function isPlaneCall(call: Call): boolean {
  const tab = maybe(call, 'tab')
  if (tab !== null) return PLANES.includes(tabWithId(call, tab).kind)
  return isPlaneTarget(maybe(call, 'path') ?? '')
}
export async function canvasShown(call: Call) {
  const target = await canvasOf(call, false)
  return {
    canvas: await canvasAt(target),
    pages: isPages(target),
    path: standsAt(target),
    root: target.place.space.root,
    name: nameOf(target, call),
    source: sourceOf(target),
  }
}
export async function readCanvas(call: Call) {
  const target = await canvasOf(call, false)
  const canvas = await canvasAt(target)
  const read = isPages(target)
    ? readablePages(canvas, await pageReads(target, canvas, maybe(call, 'pages'), call))
    : readable(canvas)
  return done({ path: target.relative, ...read }, sourceOf(target))
}
async function printedSizes(target: Target, canvas: Canvas, ops: unknown, call: Call): Promise<Map<string, number>> {
  const placing = Array.isArray(ops) && ops.some((op) => isRecord(op) && op.op === 'add_card' && op.page !== undefined)
  if (!isPages(target) || !placing) return new Map()
  return sizesOf(pagesOf(canvas), paperPlace(target, call))
}
export async function editCanvas(call: Call) {
  const target = await canvasOf(call, true)
  const before = await canvasAt(target)
  const sizes = await printedSizes(target, before, call.args.ops, call)
  applied(before, call.args.ops, sizes)
  const named = nameOf(target, call)
  await permitted(call, null, `Edit the canvas ${shownPath(named)} in ${target.place.space.name}`)
  const made = await edited(call, target, (canvas) => applied(canvas, call.args.ops, sizes))
  return done({ path: target.relative, made })
}
export async function addPictureCard(call: Call) {
  const target = await canvasOf(call, true)
  const at = placeAsked(call, {})
  const { width, height } = sidesAsked(call)
  withPicture(await canvasAt(target), '', at, { width: 0, height: 0 })
  const given = await givenPicture(call, target.place, target.path, nameOf(target, call))
  const { pictureSize } = await import('../../canvas/src/api')
  const own = await pictureSize(given)
  const size = width === undefined ? own : { width, height: height ?? Math.round((width * own.height) / own.width) }
  const carried = nothingCarried()
  const picture = await kept(given, target.path, carried)
  const made = await edited(call, target, (canvas) => withPicture(canvas, picture, at, size))
  return done({ path: target.relative, made, picture, ...pictureNotes(carried) })
}
type Change = (canvas: Canvas) => { canvas: Canvas; made: string[] }
async function edited(call: Call, target: Target, asked: Change): Promise<string[]> {
  const change: Change = (canvas) => {
    inTime(call, 'the canvas was changed')
    return asked(canvas)
  }
  const drawn = await drawnAt(target)
  const where = () => (target.draft ?? target).path
  if (drawn) {
    const done = drawn.make(change)?.made ?? []
    markOwn(call, where)
    return done
  }
  let made: string[] = []
  const make = (now: string) => {
    const before = parse(now)
    const done = change(before)
    made = done.made
    return writeCanvas(stamped(before, done.canvas, Date.now()))
  }
  if (target.draft) {
    target.draft.replace(make(target.draft.text))
    markOwn(call, where)
  } else if (target.file instanceof Writing) await fileChanged(call, target.file, make, true)
  return made
}
