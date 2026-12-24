import type { Stop, ThreadHead } from './chat/types'

export type SessionEvent =
  | { type: 'start' }
  | { type: 'ask' }
  | { type: 'answered' }
  | { type: 'end'; stop: Stop; busy: boolean }
  | { type: 'wait' }
  | { type: 'idle' }
  | { type: 'relaunch' }
  | { type: 'archive' }
  | { type: 'unarchive' }
const CIRCLE = 'M6.5 1.8a4.7 4.7 0 1 0 0 9.4 4.7 4.7 0 1 0 0-9.4z'
export const STATES = {
  running: { word: 'Working', colour: 'slate', mark: 'M6.5 1.8a4.7 4.7 0 1 1-4.7 4.7' },
  waiting: { word: 'Waiting', colour: 'blue', mark: `${CIRCLE}M6.5 3.9v2.6l1.7 1.1` },
  error: { word: 'Failed', colour: 'red', mark: `${CIRCLE}M6.5 4v3M6.5 9h.01` },
  'needs-input': {
    word: 'Needs input',
    colour: 'orange',
    mark: `${CIRCLE}M5.1 5.2a1.5 1.5 0 1 1 2.1 1.4c-.5.2-.7.6-.7 1.1M6.5 9.3h.01`,
  },
  done: { word: 'Done', colour: 'green', mark: `${CIRCLE}M4.4 6.6l1.4 1.4 2.8-2.9` },
  interrupted: { word: 'Interrupted', colour: 'yellow', mark: `${CIRCLE}M5.4 4.8v3.4M7.6 4.8v3.4` },
  archived: { word: 'Archived', colour: 'slate', mark: 'M2 3h9v2.2H2zM2.8 5.2v4.8h7.4V5.2M5.3 7h2.4' },
}
export type SessionState = keyof typeof STATES
export const FIRST_STATE: SessionState = 'done'
function ended(stop: Stop, busy: boolean): SessionState {
  if (stop === 'end') return busy ? 'waiting' : 'done'
  if (stop === 'error' || stop === 'refusal') return 'error'
  return 'interrupted'
}
export function next(state: SessionState, event: SessionEvent): SessionState {
  switch (event.type) {
    case 'start':
      return 'running'
    case 'ask':
      return state === 'running' || state === 'waiting' ? 'needs-input' : state
    case 'answered':
      return state === 'needs-input' ? 'running' : state
    case 'end':
      return state === 'archived' ? state : ended(event.stop, event.busy)
    case 'wait':
      return state === 'done' || state === 'error' || state === 'interrupted' ? 'waiting' : state
    case 'idle':
      return state === 'waiting' ? 'done' : state
    case 'relaunch':
      return state === 'running' || state === 'waiting' || state === 'needs-input' ? 'interrupted' : state
    case 'archive':
      return 'archived'
    case 'unarchive':
      return state === 'archived' ? 'done' : state
  }
}
export function isSessionState(value: unknown): value is SessionState {
  return typeof value === 'string' && Object.hasOwn(STATES, value)
}
export function stateOf(head: Pick<ThreadHead, 'state' | 'archived'>): SessionState {
  return head.archived ? 'archived' : (head.state ?? FIRST_STATE)
}
function lineOf(heads: readonly ThreadHead[]): (head: ThreadHead) => ThreadHead[] {
  const byId = new Map(heads.map((one) => [one.id, one]))
  return (head) => {
    const line = [head]
    for (let at = byId.get(head.parent ?? ''); at; at = byId.get(at.parent ?? '')) {
      const round = line.includes(at)
      line.push(at)
      if (round) break
    }
    return line
  }
}
export function topIn(heads: readonly ThreadHead[]): (head: ThreadHead) => ThreadHead {
  const line = lineOf(heads)
  return (head) => line(head).at(-1) ?? head
}
export function askingUnder(
  heads: readonly ThreadHead[],
  states: ReadonlyMap<string, SessionState>,
  id: string,
): string[] {
  const line = lineOf(heads)
  return heads
    .filter((head) => head.id !== id && states.get(head.id) === 'needs-input')
    .filter((head) => line(head).some((one) => one.parent === id))
    .map((head) => head.id)
}
export function statesOf(heads: readonly ThreadHead[]): Map<string, SessionState> {
  const topOf = topIn(heads)
  const states = new Map(heads.map((head) => [head.id, stateOf(head)]))
  for (const head of heads) {
    if (!head.parent || stateOf(head) !== 'needs-input') continue
    const top = topOf(head)
    if (top.id !== head.id && states.get(top.id) !== 'archived') states.set(top.id, 'needs-input')
  }
  return states
}
export function ordered<T extends ThreadHead>(
  heads: readonly T[],
  states: ReadonlyMap<string, SessionState>,
  unread: ReadonlySet<string>,
): T[] {
  const state = (one: T) => states.get(one.id) ?? stateOf(one)
  return heads
    .filter((one) => state(one) !== 'archived')
    .sort(
      (a, b) =>
        Number(!!b.pinned) - Number(!!a.pinned) ||
        Number(state(b) === 'needs-input') - Number(state(a) === 'needs-input') ||
        b.updated - a.updated ||
        Number(unread.has(b.id)) - Number(unread.has(a.id)),
    )
}
export function beside<T extends { id: string }>(list: readonly T[], id: string, step: 1 | -1): T | null {
  if (list.length < 2) return null
  const at = list.findIndex((one) => one.id === id)
  if (at < 0) return list[step === 1 ? 0 : list.length - 1] ?? null
  return list[(at + step + list.length) % list.length] ?? null
}
