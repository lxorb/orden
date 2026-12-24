import { overWhy, STOPPED } from '@orden/contracts'
import type { ChangeSet } from '@orden/editor'
import { oneEdit } from '@orden/markdown/edits'
import { changeOf } from '@orden/scan/search/replace'
import type { NoteDoc } from '../../documents/src/api'
import type { Keeping } from '../../workspace/src/api'
import { oneEnding, type Selected } from './anchors'
import { type Desk, type Located, type NoteAt, openNote, reachable, TYPING, wordsOf } from './desk'
import { type Planned, plan, readEdits, type Replacement } from './edits'
import { type Agent, showAgent } from './presence'
import { DocError } from './problem'
import { revOf } from './rev'
import { ropeOf } from './steps'
import type { Track, Turn } from './track'
import { trackAt, trackFor } from './tracks'
import { inTurn, startsBefore, waitedUntil } from './turns'

export const PATIENCE = 20_000
export interface NoteEdited {
  path: string
  rev: string
  edits: number
  lines: number[]
}
interface Asked {
  desk: Desk
  agent: Agent
  note: Located
  ifRev?: string | undefined
  over?: AbortSignal | undefined
  planner: (text: string, selected: Selected | null, open: NoteDoc | null, again: boolean) => Planned
}
const inTurnOf = <T>(agent: Agent, note: Located, run: () => Promise<T>) => inTurn(`${agent.id}\n${note.path}`, run)
export async function editNote(
  desk: Desk,
  agent: Agent,
  at: NoteAt,
  edits: unknown,
  ifRev?: string,
  over?: AbortSignal,
): Promise<NoteEdited> {
  const asked = readEdits(edits)
  const planner: Asked['planner'] = (text, selected, _open, again) => {
    try {
      return plan(asked, text, selected)
    } catch (error) {
      if (!again || !(error instanceof DocError) || error.code === 'overlapping') throw error
      throw new DocError('reader_edited_here', error.about, `the reader edited there: ${error.message}`)
    }
  }
  return changed({ desk, agent, note: reachable(desk, at), ifRev, over, planner })
}
export async function changeNote(
  desk: Desk,
  agent: Agent,
  at: NoteAt,
  make: (text: string) => string,
  over?: AbortSignal,
): Promise<NoteEdited> {
  const planner = (words: string) => between(words, make(words))
  return changed({ desk, agent, note: reachable(desk, at), over, planner })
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
  over?: AbortSignal,
): Promise<NoteEdited> {
  const note = reachable(desk, at)
  let first: { text: string; planned: Planned } | null = null
  const planner: Asked['planner'] = (words, _selected, open) => {
    if (first) {
      const edits = open?.live.carried(first.planned.edits, first.text)
      if (!edits) throw stale(note)
      return { edits, places: [] }
    }
    first = { text: words, planned: between(words, oneEnding(text)) }
    return first.planned
  }
  return changed({ desk, agent, note, ifRev, over, planner })
}
function changed(asked: Asked): Promise<NoteEdited> {
  const { desk, agent, note, over } = asked
  const started = Date.now()
  const late = (by: AbortSignal) => {
    const { code, why } = overWhy(by)
    return new DocError(code, note.relative, `${why} before the edit’s turn came, and nothing was changed`)
  }
  const stillTyping = () =>
    new DocError('reader_typing', note.relative, 'the reader is still writing where the edit goes')
  const run = async () => {
    let again = false
    for (;;) {
      if (over?.aborted) throw again && over.reason !== STOPPED ? stillTyping() : late(over)
      const open = openNote(desk, note)
      const done = open ? changeOpen(asked, open, again) : await changeClosed(asked)
      if (done) return done
      if (!open) continue
      if (Date.now() - started > PATIENCE) throw stillTyping()
      const quietFor = Date.now() - (open.live.readerAt ?? 0)
      await waitedUntil(Math.max(50, TYPING - quietFor + 10), over)
      again = true
    }
  }
  return startsBefore(over, late, (go) => inTurnOf(agent, note, go), run)
}
function refuseStale(text: string, { ifRev, note }: Asked) {
  if (ifRev !== undefined && revOf(text) !== ifRev) throw stale(note)
}
function stale(note: Located): DocError {
  return new DocError('rev_changed', note.relative, `${note.relative} has changed since it was read`)
}
function selectedIn(desk: Desk, open: NoteDoc): Selected | null {
  const { from, to } = desk.frontView(open)?.state.selection.main ?? {}
  return from === undefined || to === undefined ? null : { from, to }
}
function changeOpen(asked: Asked, open: NoteDoc, again: boolean): NoteEdited | null {
  const { desk, agent, note } = asked
  const text = open.live.text.toString()
  refuseStale(text, asked)
  const planned = asked.planner(text, selectedIn(desk, open), open, again)
  const last = planned.edits.at(-1)
  if (!last) return answer(note, text, planned, null)
  const typed = open.live.touchedWithin(TYPING)
  if (planned.edits.some((edit) => typed.some((one) => edit.from <= one.to && one.from <= edit.to))) return null
  const track = trackFor(agent, note.path)
  if (!track.begun && !note.draft) void desk.snapshot(note.path, text)
  track.catchUp(open)
  const changes = track.land(track.making(planned.edits, agent.thread), open)
  showAgent(open, agent, changes.mapPos(last.to, 1), desk.scheme(), desk.tabsShowing(open))
  return answer(note, open.live.text.toString(), planned, changes)
}
async function changeClosed(asked: Asked): Promise<NoteEdited | null> {
  const { desk, agent, note } = asked
  const before = await wordsOf(desk, note)
  if (openNote(desk, note) || asked.over?.aborted) return null
  refuseStale(before, asked)
  const planned = asked.planner(before, null, null, false)
  if (!planned.edits.length) return answer(note, before, planned, null)
  const track = trackFor(agent, note.path)
  track.catchUp(before)
  const turn = track.making(planned.edits, agent.thread)
  if (!(await landClosed(desk, note, track, turn, { snapshot: !track.begun }))) {
    if ((await wordsOf(desk, note)) !== before) return null
    throw new DocError(
      'rev_changed',
      note.relative,
      `nothing was written to ${note.relative}: it cannot be written here`,
    )
  }
  return answer(note, turn.changes.apply(turn.before).toString(), planned, turn.changes)
}
async function landClosed(desk: Desk, note: Located, track: Track, turn: Turn, keeping?: Keeping): Promise<boolean> {
  const edits: Replacement[] = []
  turn.changes.iterChanges((from, to, _fromB, _toB, inserted) => edits.push({ from, to, insert: inserted.toString() }))
  const wrote = await desk.replaceInNotes([changeOf(note.path, turn.before.toString(), edits)], keeping)
  if (wrote > 0) track.land(turn, null)
  return wrote > 0
}
function answer(note: Located, after: string, planned: Planned, changes: ChangeSet | null): NoteEdited {
  const text = ropeOf(after)
  return {
    path: note.relative,
    rev: revOf(after),
    edits: planned.edits.length,
    lines: planned.places.map(({ from }) => text.lineAt(changes?.mapPos(from, 1) ?? from).number - 1),
  }
}
function turnedBack(desk: Desk, agent: Agent, note: Located, turned: (track: Track) => Turn | null): Promise<string[]> {
  return inTurnOf(agent, note, async () => {
    const track = trackAt(agent.id, note.path)
    if (!track) return []
    const words = openNote(desk, note) ? '' : await wordsOf(desk, note)
    const open = openNote(desk, note)
    track.catchUp(open ?? words)
    const turn = turned(track)
    if (!turn) return []
    if (open) track.land(turn, open)
    else if (!(await landClosed(desk, note, track, turn))) return []
    return [...turn.ids]
  })
}
export const undoSomeAt = (
  desk: Desk,
  agent: Agent,
  note: Located,
  ids: ReadonlySet<string> | null,
  token?: string,
): Promise<string[]> => turnedBack(desk, agent, note, (track) => track.undoing(ids, token))
export const putBackAt = (desk: Desk, agent: Agent, note: Located, token: string): Promise<string[]> =>
  turnedBack(desk, agent, note, (track) => track.puttingBack(token))
