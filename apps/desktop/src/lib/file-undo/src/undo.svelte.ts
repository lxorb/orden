import type { Bookmark, Cause } from '@orden/contracts'
import type { Edit } from '@orden/scan/search/replace'
import type { LeftTab } from '../../session/src/api'

export interface Rewrote {
  path: string
  before: string
  after: string
}
export type FileAction = FileStep | { kind: 'many'; steps: FileStep[] }
export type FileStep =
  | {
      kind: 'move' | 'rename'
      from: string
      to: string
      folder: boolean
      relinks?: Rewrote[]
      wrote?: Rewrote[]
      follows?: boolean
      nests?: boolean
      carries?: boolean
    }
  | {
      kind: 'delete'
      path: string
      content: string
      trashId?: string
      trashedAt?: { path: string; root: string }
      back?: string
      folder?: boolean
      notes?: { path: string; content: string; id?: string }[]
      folders?: string[]
      restored?: string[]
      tabs?: LeftTab[]
    }
  | { kind: 'create'; path: string; content?: string; trashId?: string; back?: string; folder?: boolean }
  | { kind: 'keep'; root: string; before: Bookmark[]; after: Bookmark[] }
  | {
      kind: 'merge'
      from: string
      fromContent: string
      into: string
      intoContent: string
      intoAfter: string
      relinked: string[]
      relinks: Rewrote[]
      back: string
    }
  | {
      kind: 'split' | 'extract'
      from: string
      fromContent: string
      fromAfter: string
      created: string
      createdContent: string
      relinks: Rewrote[]
    }
  | {
      kind: 'replace'
      notes: {
        path: string
        content: string
        after: string
        edits: Edit[]
        taken?: string
        undid?: { before: string; after: string }
      }[]
    }
  | { kind: 'import'; paths: string[]; wrote: Record<string, string[]> }
  | ({ kind: 'copy' } & Copied)
  | {
      kind: 'archive' | 'unarchive'
      root: string
      archived: string[]
      restored: string[]
      closed: LeftTab[]
    }
  | Outside
export type Outside = { kind: 'outside' } & OutsideStep
export type OutsideStep =
  | { op: 'moved' | 'copied'; from: string; to: string }
  | { op: 'made'; path: string; ticket?: OutsideTicket }
  | { op: 'trashed' | 'replaced'; ticket: OutsideTicket }
export interface OutsideTicket {
  path: string
  back: string
  at: number
}
export type Kept = Omit<Extract<FileAction, { kind: 'delete' }>, 'kind' | 'path'>
export interface Binning {
  madeHere?: boolean
  settled?: boolean
  id?: string
}
export interface Copied {
  path: string
  folder: boolean
  from?: string
}
import { underWay } from '../../parting/src/api'
import { shownName, folderOf, nameOf, samePath } from '../../platform/src/api'
import type { FileOp } from '../../file-ops/src/api'
const KEPT = 20
export type Act = Cause['act']
export const newCause = (): Cause => ({ act: {}, ran: [] })
export const stepsOf = (action: FileAction): readonly FileStep[] => (action.kind === 'many' ? action.steps : [action])
export const startsAs = (one: FileAction | undefined, other: FileAction): boolean =>
  one !== undefined && stepsOf(one)[0] === stepsOf(other)[0]
const asOne = (steps: FileStep[]): FileAction[] => (steps.length > 1 ? [{ kind: 'many', steps }] : steps)
export function runsBy<T>(steps: readonly T[], by: (step: T) => unknown): T[][] {
  const runs: T[][] = []
  let last: unknown
  for (const step of steps) {
    const now = by(step)
    const run = runs.at(-1)
    if (run && now === last) run.push(step)
    else runs.push([step])
    last = now
  }
  return runs
}
export class FileActions {
  stack = $state.raw<FileAction[]>([])
  get last(): FileAction | undefined {
    return this.stack.at(-1)
  }
  ahead = $state.raw<FileAction[]>([])
  get next(): FileAction | undefined {
    return this.ahead.at(-1)
  }
  record(...steps: FileStep[]) {
    this.recordFor({}, ...steps)
  }
  recordFor(act: Act, ...steps: FileStep[]) {
    const [first] = steps
    if (!first) return
    const whole = this.stepOf(act)
    if (whole) {
      const joined: FileAction = { kind: 'many', steps: [...stepsOf(whole), ...steps] }
      this.stack = this.stack.map((one) => (one === whole ? joined : one))
      this.ahead = []
      return
    }
    this.#firsts.set(act, first)
    if (this.#held) this.#held.push(...steps)
    else for (const action of asOne(steps)) this.#land(action, [])
  }
  made(path: string): Cause {
    const cause = newCause()
    this.recordFor(cause.act, { kind: 'create', path })
    return cause
  }
  readonly #firsts = new WeakMap<Act, FileStep>()
  stepOf(act: Act): FileAction | undefined {
    const step = this.#firsts.get(act)
    return step && this.stack.find((one) => stepsOf(one).includes(step))
  }
  #land(action: FileAction, ahead: FileAction[]) {
    this.stack = [...this.stack, action].slice(-KEPT)
    this.ahead = ahead
  }
  #held: FileStep[] | null = null
  #queue: Promise<unknown> = Promise.resolve()
  #next: { cause: Cause | null | undefined } | null = null
  #open = 0
  within<T>(call: () => Promise<T>, cause?: Cause | null): Promise<T> {
    this.#next = { cause }
    try {
      return call()
    } finally {
      this.#next = null
    }
  }
  turn<T>(work: () => Promise<T>): Promise<T> {
    return this.step(work, false, true)
  }
  step<T>(work: (cause: Cause | null) => Promise<T>, open = false, alone = false): Promise<T> {
    const given = this.#next?.cause
    const cause = given === undefined ? newCause() : given
    const joins = !alone && this.#held !== null && (this.#next !== null || this.#open > 0)
    this.#next = null
    const run = async (): Promise<T> => {
      if (open) this.#open += 1
      try {
        if (joins) return await work(cause)
        const held: FileStep[] = (this.#held = [])
        try {
          return await work(cause)
        } finally {
          this.#held = null
          if (given) this.recordFor(given.act, ...held)
          else for (const action of asOne(held)) this.#land(action, alone ? this.ahead : [])
        }
      } finally {
        if (open) this.#open -= 1
      }
    }
    return joins || given ? run() : this.inTurn(run)
  }
  inTurn<T>(work: () => Promise<T>): Promise<T> {
    this.#waiting += 1
    const going = underWay(this.#queue.then(work, work))
    const done = () => {
      this.#waiting -= 1
    }
    this.#queue = going.then(done, done)
    return going
  }
  #waiting = 0
  get idle(): boolean {
    return this.#waiting === 0
  }
  batch<T>(work: () => Promise<T>): Promise<T> {
    return this.step(work, true)
  }
  async follow(op: FileOp) {
    if (op.op !== 'moved' || (!op.heard && op.kind !== 'space')) return
    const { heardMove } = await import('./undo-moved')
    heardMove(this.steps, op)
  }
  async moved(from: string, to: string, among: readonly FileAction[] = this.steps) {
    const { rewritten } = await import('./undo-moved')
    for (const action of among) rewritten(action, from, to)
  }
  private get steps(): FileAction[] {
    return [...this.stack, ...this.ahead, ...(this.#held ?? [])]
  }
  giveUp(action: FileAction) {
    this.stack = this.stack.filter((one) => one !== action)
    this.ahead = this.ahead.filter((one) => one !== action)
  }
  drop(left: FileStep[] = []) {
    const last = this.last
    if (!last) return
    const steps = stepsOf(last)
    const done = steps.filter((one) => !left.includes(one))
    if (last.kind === 'many' && done.length < steps.length) {
      last.steps = left
      const back: FileAction = { kind: 'many', steps: done }
      if (done.length && doesAgain(back)) this.ahead = [...this.ahead, back]
    } else if (done.length) {
      this.stack = [...this.stack.slice(0, -1), ...asOne(left)]
      this.ahead = doesAgain(last) ? [...this.ahead, last] : []
    }
  }
  trashed(path: string, id: string) {
    const last = this.#held?.at(-1) ?? this.last
    const step = last?.kind === 'many' ? last.steps.at(-1) : last
    if (step?.kind === 'delete' && samePath(step.path, path)) step.trashId = id
  }
  forget(trashId: string) {
    const kept = (step: FileStep) => !('trashId' in step) || step.trashId !== trashId
    const left = (actions: readonly FileAction[]) =>
      actions.flatMap((action): FileAction[] => {
        if (action.kind !== 'many') return kept(action) ? [action] : []
        const steps = action.steps.filter(kept)
        return steps.length ? [{ kind: 'many' as const, steps }] : []
      })
    this.stack = left(this.stack)
    this.ahead = left(this.ahead)
  }
  get label(): string | null {
    return labelOf(this.last)
  }
  get canRedo(): boolean {
    return this.next !== undefined
  }
}
const isReplaced = (step: FileStep) => step.kind === 'outside' && step.op === 'replaced'
export function headOf(action: FileAction): FileAction {
  if (action.kind !== 'many') return action
  return action.steps.find((one) => !isReplaced(one)) ?? action.steps[0] ?? action
}
function labelOf(whole: FileAction | undefined): string | null {
  if (!whole) return null
  const action = headOf(whole)
  const several =
    whole.kind === 'many' &&
    whole.steps.every((one) => one.kind === action.kind) &&
    whole.steps.filter((one) => !isReplaced(one)).length > 1
  switch (action.kind) {
    case 'move':
      return several ? 'Undo the move' : `Undo moving ${shownName(nameOf(action.to))}`
    case 'rename':
      return `Undo renaming ${shownName(nameOf(action.to))}`
    case 'delete':
      return several ? 'Undo the deletion' : `Undo deleting ${shownName(nameOf(action.path))}`
    case 'merge':
      return `Undo merging ${shownName(nameOf(action.from))}`
    case 'split':
      return `Undo splitting ${shownName(nameOf(action.from))}`
    case 'extract':
      return `Undo extracting from ${shownName(nameOf(action.from))}`
    case 'replace':
      return 'Undo the replacement'
    case 'import':
      return 'Undo the import'
    case 'copy':
      return 'Undo the copy'
    case 'archive':
      return `Undo archiving ${shownName(nameOf(action.archived[0] ?? ''))}`
    case 'unarchive':
      return `Undo unarchiving ${shownName(nameOf(action.restored.at(-1) ?? ''))}`
    case 'create':
      return `Undo making ${shownName(nameOf(action.path))}`
    case 'outside':
      return outsideLabel(action, several)
    case 'keep':
      return 'Undo the move'
    case 'many':
      return null
  }
}
function doesAgain(action: FileAction): boolean {
  switch (action.kind) {
    case 'move':
    case 'rename':
    case 'delete':
    case 'archive':
    case 'unarchive':
    case 'create':
    case 'keep':
    case 'replace':
      return true
    case 'many':
      return action.steps.every(doesAgain)
    case 'copy':
      return action.from !== undefined
    case 'outside':
      return true
    case 'merge':
    case 'split':
    case 'extract':
    case 'import':
      return false
  }
}
function outsideLabel(step: OutsideStep, several: boolean): string {
  switch (step.op) {
    case 'moved':
      if (several) return 'Undo the move'
      return `Undo ${samePath(folderOf(step.from), folderOf(step.to)) ? 'renaming' : 'moving'} ${nameOf(step.to)}`
    case 'copied':
      return 'Undo the copy'
    case 'made':
      return `Undo making ${nameOf(step.path)}`
    case 'trashed':
    case 'replaced':
      return several ? 'Undo the deletion' : `Undo deleting ${nameOf(step.ticket.path)}`
  }
}
let sidebarLast = false
export function used(target: EventTarget | null) {
  if (!(target instanceof Element) || target.matches('body,html')) return
  if (target.closest('[data-sidebar]')) {
    sidebarLast = !target.closest('[data-panel]:not([data-panel=tree])')
  } else if (!target.closest('[role=menu],[role=dialog],[role=status],[role=tooltip]')) {
    sidebarLast = false
  }
}
export function sidebarKey(event: KeyboardEvent, pressed: (id: string) => boolean) {
  const key =
    event.defaultPrevented || !sidebarLast
      ? null
      : pressed('edit.undo')
        ? 'undo'
        : pressed('edit.redo') || pressed('edit.redo.alt')
          ? 'redo'
          : null
  if (!key && !/^(Control|Meta|Shift|Alt|AltGraph|CapsLock)$/.test(event.key)) used(event.target)
  const field = event.target instanceof Element && event.target.closest('input,textarea,select')
  return field ? null : key
}
