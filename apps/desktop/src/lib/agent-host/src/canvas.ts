import { shownPath } from '@orden/markdown/shown'
import type { AgentAnswer } from '../../automation/src/api'
import { readable as guarded, wordsAt } from '../../reader-verbs/src/api'
import { type Canvas, readCanvas as parse, writeCanvas } from '@orden/markdown/canvas'
import { merged, stamped } from '@orden/markdown/canvas-merge'
import { invoke, type Reached } from '../../platform/src/api'
import { type NoteDoc } from '../../documents/src/api'
import { fileWritten, judgedNote, writing as writingNote, type Writing } from './written'
import { workspace } from '../../workspace/src/api'
import { isCanvasTarget, isPagesTarget } from '@orden/markdown/links'
import {
  agentReach,
  asked,
  type Call,
  done,
  inTime,
  maybe,
  need,
  Refused,
  namedTab,
  tabsOwnSpace,
  docSource,
  judged,
  judgedForWriting,
  onDisk,
  type Place,
  placeOf,
  sharedSource,
  tabWithId,
} from '../../agent-verbs/src/api'
import { inTurn } from '../../agent-docs/src/api'
import { applied, readable, withPicture } from './canvas-ops'
import { givenPicture, kept, nothingCarried, pictureNotes, placeAsked, sidesAsked } from './pictures'
import { readablePages } from './pages-ops'
import { readsOf, sizesOf } from './pages-read'
import { pagesAsked } from './pdf-text'
import { pagesOf } from '@orden/markdown/pages'
import { isRecord } from '../../platform/src/api'
import { kindsWhere } from '../../tab-kinds/src/api'

interface Target {
  place: Place
  relative: string
  path: string | null
  reached: Reached | null
  writing: Writing | null
  draft: NoteDoc | null
}
async function canvasOf(call: Call, writing: boolean): Promise<Target> {
  if (maybe(call, 'tab') !== null) return canvasInTab(call, writing)
  const place = placeOf(call)
  const asked = need(call, 'path')
  const relative = writing ? judgedForWriting(asked) : judged(asked)
  if (!isCanvasTarget(relative) && !isPagesTarget(relative)) {
    throw new Refused('bad_arguments', `${relative} is not a canvas or a notebook`)
  }
  const path = onDisk(place, relative)
  if (writing) {
    const note = await writingNote(call, { place, relative })
    return { place, relative, path, reached: judgedNote(note).reached, writing: note, draft: null }
  }
  return { place, relative, path, reached: await guarded(call, path, relative), writing: null, draft: null }
}
const PLANES = kindsWhere((one) => one.plane)
async function canvasInTab(call: Call, writing: boolean): Promise<Target> {
  const { tab, place, relative } = namedTab(call, PLANES, 'a canvas or notebook')
  if (relative !== null) {
    const args = { ...call.args, tab: null, path: relative, space: place.space.id }
    return await canvasOf({ ...call, args }, writing)
  }
  if (tab.path !== null) throw new Refused('by_hand', `tab ${tab.id} is outside every space`)
  if (tab.note.shared !== null) {
    throw new Refused('by_hand', `tab ${tab.id} is a canvas somebody shared, kept by its room`)
  }
  tabsOwnSpace(call, tab, place)
  return { place, relative: '', path: null, reached: null, writing: null, draft: tab.note }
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
  if (open) {
    open.flush()
    return parse(open.text)
  }
  const words = target.reached === null ? null : await wordsAt(target.reached, target.relative)
  if (words === null) throw new Refused('no_such_file', 'there is no canvas there')
  return parse(words)
}
function isPages(target: Target): boolean {
  return target.draft ? target.draft.kind === 'pages' : isPagesTarget(target.relative)
}
function nameOf(target: Target, call: Call): string {
  return target.relative || `tab ${maybe(call, 'tab') ?? ''}`
}
const FIELDS_AT_ONCE = 20
function paperPlace(target: Target, call: Call) {
  return { note: target.path, root: target.place.space.root, reach: agentReach(call) }
}
async function pageReads(target: Target, canvas: Canvas, numbers: string | null, call: Call) {
  const pages = pagesOf(canvas)
  const asked = new Set(
    numbers === null ? pagesAsked(`1-${FIELDS_AT_ONCE}`, pages.length) : pagesAsked(numbers, pages.length),
  )
  return readsOf(
    pages.filter((_, at) => asked.has(at + 1)),
    paperPlace(target, call),
  )
}
export function isPlaneCall(call: Call): boolean {
  const tab = maybe(call, 'tab')
  if (tab !== null) return PLANES.includes(tabWithId(call, tab).kind)
  const path = maybe(call, 'path') ?? ''
  return isCanvasTarget(path) || isPagesTarget(path)
}
export async function canvasShown(call: Call) {
  const target = await canvasOf(call, false)
  return {
    canvas: await canvasAt(target),
    pages: isPages(target),
    path: target.path,
    root: target.place.space.root,
    name: nameOf(target, call),
    source: target.draft ? docSource(target.draft) : sharedSource(target.place, target.relative),
  }
}
export async function readCanvas(call: Call): Promise<AgentAnswer> {
  const target = await canvasOf(call, false)
  const canvas = await canvasAt(target)
  const read = isPages(target)
    ? readablePages(canvas, await pageReads(target, canvas, maybe(call, 'pages'), call))
    : readable(canvas)
  return done(
    { path: target.relative, ...read },
    target.draft ? docSource(target.draft) : sharedSource(target.place, target.relative),
  )
}
async function printedSizes(target: Target, canvas: Canvas, ops: unknown, call: Call): Promise<Map<string, number>> {
  const placing = Array.isArray(ops) && ops.some((op) => isRecord(op) && op.op === 'add_card' && op.page !== undefined)
  if (!isPages(target) || !placing) return new Map()
  return sizesOf(pagesOf(canvas), paperPlace(target, call))
}
export async function editCanvas(call: Call): Promise<AgentAnswer> {
  const target = await canvasOf(call, true)
  const before = await canvasAt(target)
  const sizes = await printedSizes(target, before, call.args.ops, call)
  applied(before, call.args.ops, sizes)
  const named = nameOf(target, call)
  const question = await asked(call, null, `Edit the canvas ${shownPath(named)} in ${target.place.space.name}`)
  if (question) return question
  const made = await edited(target, (canvas) => applied(canvas, call.args.ops, sizes))
  return done({ path: target.relative, made })
}
export async function addPictureCard(call: Call): Promise<AgentAnswer> {
  const target = await canvasOf(call, true)
  const at = placeAsked(call, {})
  const { width, height } = sidesAsked(call)
  withPicture(await canvasAt(target), '', at, { width: 0, height: 0 })
  const given = await givenPicture(call, target.place, target.path, nameOf(target, call))
  if (!(given instanceof File)) return given
  const { pictureSize } = await import('../../canvas/src/api')
  const own = await pictureSize(given)
  const size = width === undefined ? own : { width, height: height ?? Math.round((width * own.height) / own.width) }
  const carried = nothingCarried()
  const picture = await kept(given, target.path, carried)
  inTime(call, 'the picture was put on the canvas')
  const made = await edited(target, (canvas) => withPicture(canvas, picture, at, size))
  return done({ path: target.relative, made, picture, ...pictureNotes(carried) })
}
type Change = (canvas: Canvas) => { canvas: Canvas; made: string[] }
async function edited(target: Target, change: Change): Promise<string[]> {
  const drawn = await drawnAt(target)
  if (drawn) {
    const done = change(drawn.canvas)
    drawn.edit(done.canvas)
    return done.made
  }
  const open = openAs(target)
  if (open) {
    open.flush()
    const before = parse(open.text)
    const done = change(before)
    open.replace(writeCanvas(stamped(before, done.canvas, Date.now())))
    return done.made
  }
  const { path, reached, writing: note } = target
  if (path === null || reached === null || note === null) {
    throw new Refused('no_such_file', 'there is no canvas there')
  }
  return inTurn(path, async () => {
    const was = await wordsAt(reached, target.relative)
    if (was === null) throw new Refused('no_such_file', 'there is no canvas there')
    const before = parse(was)
    const done = change(before)
    const mine = stamped(before, done.canvas, Date.now())
    const now = (await wordsAt(reached, target.relative)) ?? was
    const kept = now === was ? mine : merged(mine, parse(now))
    await invoke('snapshot_note', { path, content: now }).catch(() => undefined)
    await fileWritten(note, writeCanvas(kept))
    return done.made
  })
}
