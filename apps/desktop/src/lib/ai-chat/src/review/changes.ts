import { type Mode, rightsHolder, rightsKey, type Thread, type Turn } from '../../../ai-providers/src/api'

interface Spot {
  from: number
  to: number
  removed: string
  inserted: string
}
export interface Edit {
  id: string
  agent: string
  path: string
  at: number
  spots: readonly Spot[]
  thread?: string
}
export interface Change extends Edit {
  turn: string | null
  added: number
  removed: number
}
interface InNote<T> {
  path: string
  agent: string
  changes: T[]
}
export type NoteChanges = InNote<Change> & Pick<Change, 'added' | 'removed'>
const AGENT = 'orden-'
export function agentOf(provider: string): string {
  return `${AGENT}${rightsKey(provider)}`
}
export function providerOf(agent: string): string | null {
  return agent.startsWith(AGENT) ? rightsHolder(agent.slice(AGENT.length)) : null
}
export function linesOf(words: string): number {
  if (!words) return 0
  const lines = words.split('\n').length
  return words.endsWith('\n') ? lines - 1 : lines
}
export function providersOf(thread: Pick<Thread, 'provider' | 'turns'>): string[] {
  const all = new Set([thread.provider])
  for (const turn of thread.turns) if (turn.role === 'model' && turn.provider) all.add(turn.provider)
  return [...all]
}
export function checkpoints(turns: readonly Turn[]): Turn[] {
  return turns.filter((turn) => turn.role === 'you' && !turn.steered)
}
export function answered(turns: readonly Turn[], at: number): string | null {
  let found: string | null = null
  for (const turn of checkpoints(turns)) if (turn.at <= at) found = turn.id
  return found
}
export type Reviewed = Pick<Thread, 'id' | 'provider' | 'turns'> & { mode?: Mode; helpers?: readonly string[] }
type Sent = Pick<Thread, 'turns'> & { mode?: Mode }
const reviewedIn = (mode: Mode | undefined) => mode !== 'auto' && mode !== 'full'
export function reviewedAt(thread: Sent, at: number): boolean {
  let mode = thread.mode
  for (const turn of checkpoints(thread.turns)) if (turn.at <= at) mode = turn.mode ?? thread.mode
  return reviewedIn(mode)
}
export function reviewedTurns(thread: Sent): Turn[] {
  let reviewed = reviewedIn(thread.mode)
  return thread.turns.filter((turn) => {
    if (turn.role === 'you' && !turn.steered) reviewed = reviewedIn(turn.mode ?? thread.mode)
    return reviewed
  })
}
export function changesOf(
  thread: Reviewed,
  edits: readonly Edit[],
  answering: (provider: string, at: number) => string | null,
  kept: ReadonlySet<string>,
): Change[] {
  const threads = new Set([thread.id, ...(thread.helpers ?? [])])
  const changes: Change[] = []
  for (const edit of edits) {
    if (kept.has(edit.id)) continue
    const provider = providerOf(edit.agent)
    if (provider === null) continue
    const by = edit.thread ?? answering(provider, edit.at)
    if (by === null || !threads.has(by)) continue
    changes.push({
      ...edit,
      turn: answered(thread.turns, edit.at),
      added: edit.spots.reduce((sum, spot) => sum + linesOf(spot.inserted), 0),
      removed: edit.spots.reduce((sum, spot) => sum + linesOf(spot.removed), 0),
    })
  }
  return changes.sort((one, other) => one.at - other.at)
}
export function inNotes<T extends Edit>(changes: readonly T[]): InNote<T>[] {
  const notes = new Map<string, InNote<T>>()
  for (const change of changes) {
    const { path, agent } = change
    const note = notes.get(`${agent}\n${path}`) ?? { path, agent, changes: [] }
    note.changes.push(change)
    notes.set(`${agent}\n${path}`, note)
  }
  return [...notes.values()]
}
export function byNote(changes: readonly Change[]): NoteChanges[] {
  const sum = (these: Change[], of: 'added' | 'removed') => these.reduce((all, one) => all + one[of], 0)
  return inNotes(changes).map((note) => ({
    ...note,
    added: sum(note.changes, 'added'),
    removed: sum(note.changes, 'removed'),
  }))
}
export function changesSince(changes: readonly Change[], turns: readonly Turn[], turn: string): Change[] {
  const marks = checkpoints(turns).map((one) => one.id)
  const from = marks.indexOf(turn)
  if (from < 0) return []
  const after = new Set(marks.slice(from))
  return changes.filter((change) => change.turn !== null && after.has(change.turn))
}
