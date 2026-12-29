import { type Cause, ChangedSince, type Saved, unawaited, wasOf } from '@orden/contracts'
import { oneEdit } from '@orden/markdown/edits'
import { applied, appliedToFile, type Edit, reverse } from '@orden/scan/search/replace'
import { inEditorCount, type NoteDoc, unixLines, wroteHere } from '../../documents/src/api'
import { links } from '../../link-index/src/api'
import { underWay } from '../../parting/src/api'
import { keepVersion, look, oneWriteAt, saidElsewhere, writeNoteOver } from '../../platform/src/api'

export interface HoldsOpen {
  documentAt(path: string): NoteDoc | null
  saveNow(note: NoteDoc, path: string): Promise<Saved>
}
type Past = (before: string, edits: readonly Edit[]) => Edit[] | null
export type Make = (now: string, past: Past) => string | Edit[] | null
export interface Changed {
  kind: Saved['kind'] | 'left'
  before: string
  after: string
  back: Edit[]
  why: string
}
export class Unwritten extends Error {
  constructor(
    readonly wrote: Changed,
    path: string,
  ) {
    super(`${path} was not written: ${wrote.why}`)
  }
}
export interface Hearing {
  there(path: string): Promise<boolean>
  made(path: string): Promise<void>
  wrote(path: string, content: string): void
  changed?: Hearing['made']
}
let hearing: Hearing | null = null
export const heard = (): Hearing | null => hearing
export function hearWrites(one: Hearing): () => void {
  hearing = one
  return () => {
    if (hearing === one) hearing = null
  }
}
const TRIES = 10
export const changeText = (...asked: Parameters<typeof textChanged>): Promise<Changed> =>
  underWay(textChanged(...asked))
async function textChanged(
  ws: HoldsOpen,
  path: string,
  make: Make,
  how: { keep?: boolean; at?: string; arrived?: boolean; cause?: Cause | null | undefined } = {},
): Promise<Changed> {
  const opened = () => ws.documentAt(how.at ?? path)
  let kept: string | null = null
  for (let tries = 1; ; tries += 1) {
    const open = opened()
    if (open) {
      const { edits, ...made } = madeOf(open.text, make, (before) => open.live?.since(before) ?? null)
      if (how.keep && edits.length && kept !== made.before) {
        await keepVersion(path, made.before)
        kept = made.before
        continue
      }
      if (edits.length) {
        const alone = !open.dirty
        open.edited(edits, made.after, undefined, !how.arrived)
        if (how.cause || (how.cause === null && alone)) open.ledBy(how.cause)
      } else if (made.kind === 'left' || !open.dirty) return made
      const saved = await ws.saveNow(open, path)
      if ('why' in saved) throw new Unwritten({ ...made, kind: saved.kind, why: saved.why }, path)
      return { ...made, kind: saved.kind }
    }
    const done = await oneWriteAt(path, async (turn) => {
      const read = await look(path)
      if (opened()) return null
      const { edits, ...made } = madeOf(read.kind === 'text' ? unixLines(read.text) : null, make)
      if (read.kind !== 'text' || !edits.length) return made
      const words = appliedToFile(read.text, edits)
      await turn.write(async () => {
        if (how.keep) await keepVersion(path, read.text)
        await writeNoteOver(path, words, wasOf(read))
        saidElsewhere(path, words)
        unawaited(Promise.resolve(hearing?.changed?.(path)))
      })
      links.noteSaved(path, words, 'here', how.cause)
      unawaited(wroteHere(path))
      return made
    }).catch((error: unknown) => {
      if (error instanceof ChangedSince && tries < TRIES) return null
      throw error
    })
    if (done) return done
  }
}
export const unwritten = (error: unknown): Changed => {
  if (error instanceof Unwritten) return error.wrote
  throw error
}
export const turned =
  (before: string, after: string): Make =>
  (_now, past) => {
    const edit = oneEdit(unixLines(before), unixLines(after))
    return past(unixLines(before), edit ? [edit] : [])
  }
function madeOf(now: string | null, make: Make, since?: (before: string) => Since | null) {
  const said = now === null ? null : make(now, (before, edits) => carriedPast(now, before, edits, since))
  const one = typeof said === 'string' && now !== null ? oneEdit(now, unixLines(said)) : null
  const edits = typeof said === 'string' ? (one ? [one] : []) : (said ?? [])
  const before = now ?? ''
  const kind: Changed['kind'] = said === null ? 'left' : 'written'
  return { kind, edits, before, after: applied(before, edits), back: reverse(before, edits), why: '' }
}
type Since = NonNullable<ReturnType<NonNullable<NoteDoc['live']>['since']>>
function carriedPast(
  now: string,
  before: string,
  edits: readonly Edit[],
  since?: (before: string) => Since | null,
): Edit[] | null {
  const flat = inEditorCount(before, edits)
  if (now === applied(flat.words, flat.edits)) return []
  const hunks: { from: number; to: number; grew: number }[] = []
  const hunk = (from: number, to: number, long: number) => hunks.push({ from, to, grew: long - (to - from) })
  const steps = since?.(flat.words)
  const one = steps ? null : oneEdit(flat.words, now)
  steps?.iterChangedRanges((from, to, fromNow, toNow) => hunk(from, to, toNow - fromNow))
  if (one) hunk(one.from, one.to, one.insert.length)
  if (flat.edits.some((edit) => hunks.some(({ from, to }) => from < edit.to && to > edit.from))) return null
  return flat.edits.map((edit) => {
    const grew = hunks.reduce((sum, { from, to, grew }) => (to <= edit.from && from < edit.to ? sum + grew : sum), 0)
    return { ...edit, from: edit.from + grew, to: edit.to + grew }
  })
}
