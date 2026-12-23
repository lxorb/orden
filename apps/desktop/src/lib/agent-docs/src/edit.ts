import { oneEdit } from '@orden/markdown/edits'
import { applied, changeOf, type Edit } from '@orden/scan/search/replace'
import type { Keeping } from '../../workspace/src/api'
import type { NoteDoc } from '../../documents/src/api'
import { oneEnding, type Selected } from './anchors'
import { type Desk, type Located, type NoteAt, openNote, reachable, TYPING, wordsOf } from './desk'
import { type Planned, plan, readEdits } from './edits'
import { type Agent, showAgent } from './presence'
import { DocError } from './problem'
import { revOf } from './rev'
import type { Track, TurnedBack } from './track'
import { trackAt, trackFor } from './tracks'
import { inTurn, startsBefore, waitedUntil } from './turns'

export const PATIENCE = 20_000
export interface NoteEdited {
  path: string
  rev: string
  edits: number
  lines: number[]
}
function keyOf(agent: string, path: string): string {
  return `${agent}\n${path}`
}
type Planner = (text: string, selected: Selected | null, open: NoteDoc | null, again: boolean) => Planned
export async function editNote(
  desk: Desk,
  agent: Agent,
  at: NoteAt,
  edits: unknown,
  ifRev?: string,
  deadline?: AbortSignal,
): Promise<NoteEdited> {
  const asked = readEdits(edits)
  return changed(desk, agent, reachable(desk, at), { ifRev, deadline }, (text, selected, _open, again) => {
    try {
      return plan(asked, text, selected)
    } catch (error) {
      if (again && error instanceof DocError && error.code !== 'overlapping') {
        throw new DocError('reader_edited_here', error.about, `the reader edited there: ${error.message}`)
      }
      throw error
    }
  })
}
export async function changeNote(
  desk: Desk,
  agent: Agent,
  at: NoteAt,
  make: (text: string) => string,
  deadline?: AbortSignal,
): Promise<NoteEdited> {
  return changed(desk, agent, reachable(desk, at), { deadline }, (words) => between(words, make(words)))
}
function between(words: string, wanted: string): Planned {
  const edit = oneEdit(words, wanted)
  return { edits: edit ? [edit] : [], places: [] }
}
export async function writeNote(
  desk: Desk,
  agent: Agent,
  at: NoteAt,
  text: string,
  ifRev?: string,
  deadline?: AbortSignal,
): Promise<NoteEdited> {
  const note = reachable(desk, at)
  const wanted = oneEnding(text)
  let first: { text: string; planned: Planned } | null = null
  return changed(desk, agent, note, { ifRev, deadline }, (words, _selected, open) => {
    if (first) {
      const edits = open?.live.carried(first.planned.edits, first.text)
      if (!edits) throw stale(note)
      return { edits, places: [] }
    }
    first = { text: words, planned: between(words, wanted) }
    return first.planned
  })
}
interface Bounds {
  ifRev?: string | undefined
  deadline: AbortSignal | undefined
}
function changed(
  desk: Desk,
  agent: Agent,
  note: Located,
  { ifRev, deadline }: Bounds,
  planner: Planner,
): Promise<NoteEdited> {
  const started = Date.now()
  return startsBefore(
    deadline,
    () => ranOut(note, false),
    (go) => inTurn(keyOf(agent.id, note.path), go),
    () => change(desk, agent, note, { ifRev, deadline, started }, planner),
  )
}
function ranOut(note: Located, waitedOnTheReader: boolean): DocError {
  if (waitedOnTheReader) return stillTyping(note)
  return new DocError(
    'timeout',
    note.relative,
    'the time to answer ran out before the edit’s turn came, and nothing was changed',
  )
}
function stillTyping(note: Located): DocError {
  return new DocError('reader_typing', note.relative, 'the reader is still writing where the edit goes')
}
async function change(
  desk: Desk,
  agent: Agent,
  note: Located,
  { ifRev, deadline, started }: Bounds & { started: number },
  planner: Planner,
): Promise<NoteEdited> {
  let again = false
  for (;;) {
    if (deadline?.aborted) throw ranOut(note, again)
    const open = openNote(desk, note)
    if (!open) {
      const done = await changeClosed(desk, agent, note, ifRev, planner)
      if (done) return done
      continue
    }
    const done = changeOpen(desk, agent, note, open, ifRev, planner, again)
    if (done) return done
    if (Date.now() - started > PATIENCE) throw stillTyping(note)
    await quiet(open, deadline)
    again = true
  }
}
function quiet(note: NoteDoc, deadline: AbortSignal | undefined): Promise<void> {
  const last = note.live.readerAt ?? 0
  return waitedUntil(Math.max(50, TYPING - (Date.now() - last) + 10), deadline)
}
function refuseStale(text: string, ifRev: string | undefined, note: Located) {
  if (ifRev !== undefined && revOf(text) !== ifRev) throw stale(note)
}
function stale(note: Located): DocError {
  return new DocError('rev_changed', note.relative, `${note.relative} has changed since it was read`)
}
function meet(one: { from: number; to: number }, other: { from: number; to: number }): boolean {
  return one.from <= other.to && other.from <= one.to
}
function selectedIn(desk: Desk, open: NoteDoc): Selected | null {
  const view = desk.frontView(open)
  if (!view) return null
  const { from, to } = view.state.selection.main
  return { from, to }
}
function changeOpen(
  desk: Desk,
  agent: Agent,
  note: Located,
  open: NoteDoc,
  ifRev: string | undefined,
  planner: Planner,
  again: boolean,
): NoteEdited | null {
  const text = open.live.text.toString()
  refuseStale(text, ifRev, note)
  const planned = planner(text, selectedIn(desk, open), open, again)
  if (!planned.edits.length) return answer(note, text, planned, null)
  const typed = open.live.touchedWithin(TYPING)
  if (planned.edits.some((edit) => typed.some((one) => meet(one, edit)))) return null
  const track = trackFor(agent, note.path)
  const changes = track.applyOpen(open, planned.edits, track.nextId(agent.thread))
  if (!track.versionKept && !note.draft) void desk.snapshot(note.path, text)
  track.versionKept = true
  const last = planned.edits.at(-1)
  if (last) showAgent(open, agent, changes.mapPos(last.to, 1), desk.scheme(), desk.tabsShowing(open))
  return answer(note, open.live.text.toString(), planned, changes)
}
async function changeClosed(
  desk: Desk,
  agent: Agent,
  note: Located,
  ifRev: string | undefined,
  planner: Planner,
): Promise<NoteEdited | null> {
  const before = await wordsOf(desk, note)
  if (openNote(desk, note)) return null
  refuseStale(before, ifRev, note)
  const planned = planner(before, null, null, false)
  if (!planned.edits.length) return answer(note, before, planned, null)
  const after = applied(before, planned.edits)
  const track = trackFor(agent, note.path)
  track.catchUp(before)
  const id = track.nextId(agent.thread)
  const wrote = await writeClosed(desk, note, before, planned.edits, { snapshot: !track.versionKept })
  if (!wrote) {
    if ((await wordsOf(desk, note)) !== before) return null
    throw new DocError(
      'rev_changed',
      note.relative,
      `nothing was written to ${note.relative}: it cannot be written here`,
    )
  }
  track.versionKept = true
  track.recordClosed(before, planned.edits, after, id)
  return answer(note, after, planned, null)
}
async function writeClosed(
  desk: Desk,
  note: Located,
  before: string,
  edits: readonly Edit[],
  keeping?: Keeping,
): Promise<boolean> {
  return (await desk.replaceInNotes([changeOf(note.path, before, [...edits])], keeping)) > 0
}
function answer(
  note: Located,
  after: string,
  planned: Planned,
  changes: { mapPos(at: number, assoc?: number): number } | null,
): NoteEdited {
  const starts = [0]
  for (let at = after.indexOf('\n'); at !== -1; at = after.indexOf('\n', at + 1)) starts.push(at + 1)
  const lineOf = (at: number) => {
    let low = 0
    let high = starts.length - 1
    while (low < high) {
      const middle = (low + high + 1) >> 1
      if ((starts[middle] ?? 0) <= at) low = middle
      else high = middle - 1
    }
    return low
  }
  const moved = (at: number) => {
    if (changes) return changes.mapPos(at, 1)
    let shift = 0
    for (const edit of planned.edits) {
      if (edit.from > at) break
      if (edit.to <= at) shift += edit.insert.length - (edit.to - edit.from)
    }
    return at + shift
  }
  return {
    path: note.relative,
    rev: revOf(after),
    edits: planned.edits.length,
    lines: planned.places.map((place) => lineOf(moved(place.from))),
  }
}
async function turnedBack(
  desk: Desk,
  agent: Agent,
  note: Located,
  turn: (track: Track, at: NoteDoc | string) => TurnedBack | null,
): Promise<string[]> {
  return inTurn(keyOf(agent.id, note.path), async () => {
    const track = trackAt(agent.id, note.path)
    if (!track) return []
    const words = openNote(desk, note) ? '' : await wordsOf(desk, note)
    const open = openNote(desk, note)
    const back = turn(track, open ?? words)
    if (open || !back) return back?.ids ?? []
    let wrote = false
    try {
      wrote = await writeClosed(desk, note, words, back.edits)
    } finally {
      if (!wrote) back.refused()
    }
    return wrote ? back.ids : []
  })
}
export const undoAgent = async (desk: Desk, agent: Agent, at: NoteAt): Promise<{ undone: number }> => ({
  undone: (await undoSomeAt(desk, agent, reachable(desk, at), null)).length,
})
export const undoSomeAt = (
  desk: Desk,
  agent: Agent,
  note: Located,
  ids: ReadonlySet<string> | null,
  token?: string,
): Promise<string[]> => turnedBack(desk, agent, note, (track, at) => track.undo(at, ids, token))
export const putBackAt = (desk: Desk, agent: Agent, note: Located, token: string): Promise<string[]> =>
  turnedBack(desk, agent, note, (track, at) => track.putBack(at, token))
