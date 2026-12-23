import type { Bookmark } from '@orden/contracts'
import type { Edit } from '@orden/scan/search/replace'
import type { LeftTab } from '../../session/src/api'

export type FileAction =
  | {
      kind: 'move' | 'rename'
      from: string
      to: string
      rewrote?: boolean
      wrote?: { path: string; before: string; after: string }[]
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
  | { kind: 'many'; steps: FileAction[] }
  | { kind: 'keep'; root: string; before: Bookmark[]; after: Bookmark[] }
  | {
      kind: 'merge'
      from: string
      fromContent: string
      into: string
      intoContent: string
      intoAfter: string
      relinked?: string[]
      relinks?: { path: string; before: string; after: string }[]
      back?: string
    }
  | {
      kind: 'split' | 'extract'
      from: string
      fromContent: string
      fromAfter: string
      created: string
      createdContent: string
      relinked?: string[]
      relinks?: { path: string; before: string; after: string }[]
    }
  | {
      kind: 'replace'
      notes: { path: string; content: string; after: string; edits: Edit[]; taken?: string; down?: boolean }[]
    }
  | { kind: 'import'; paths: string[]; wrote: Record<string, string[]> }
  | { kind: 'copy'; made: Copied[] }
  | {
      kind: 'archive' | 'unarchive'
      root: string
      archived: string[]
      restored: string[]
      closed: LeftTab[]
    }
  | { kind: 'outside'; steps: OutsideStep[] }
export type OutsideStep =
  | { op: 'moved' | 'copied'; pairs: { from: string; to: string }[] }
  | { op: 'made'; path: string; ticket?: OutsideTicket }
  | { op: 'trashed' | 'replaced'; tickets: OutsideTicket[] }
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
import { shownName, folderOf, nameOf, samePath } from '../../platform/src/api'
import type { FileOp } from '../../file-ops/src/api'
const KEPT = 20
const asOne = (steps: FileAction[]): FileAction[] => (steps.length > 1 ? [{ kind: 'many', steps }] : steps)
export class FileActions {
  stack = $state.raw<FileAction[]>([])
  get last(): FileAction | undefined {
    return this.stack.at(-1)
  }
  ahead = $state.raw<FileAction[]>([])
  get next(): FileAction | undefined {
    return this.ahead.at(-1)
  }
  record(action: FileAction) {
    if (this.#held) this.#held.push(action)
    else this.#land(action, [])
  }
  #land(action: FileAction, ahead: FileAction[]) {
    this.stack = [...this.stack, action].slice(-KEPT)
    this.ahead = ahead
  }
  #held: FileAction[] | null = null
  #queue: Promise<unknown> = Promise.resolve()
  #next = false
  #open = 0
  within<T>(call: () => Promise<T>): Promise<T> {
    this.#next = true
    try {
      return call()
    } finally {
      this.#next = false
    }
  }
  turn<T>(work: () => Promise<T>): Promise<T> {
    return this.step(work, false, true)
  }
  step<T>(work: () => Promise<T>, open = false, alone = false): Promise<T> {
    const joins = !alone && this.#held !== null && (this.#next || this.#open > 0)
    this.#next = false
    const run = async (): Promise<T> => {
      if (open) this.#open += 1
      try {
        if (joins) return await work()
        const held: FileAction[] = (this.#held = [])
        try {
          return await work()
        } finally {
          this.#held = null
          for (const action of asOne(held)) this.#land(action, alone ? this.ahead : [])
        }
      } finally {
        if (open) this.#open -= 1
      }
    }
    if (joins) return run()
    this.#waiting += 1
    const going = this.#queue.then(run, run)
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
  async moved(from: string, to: string) {
    const { rewritten } = await import('./undo-moved')
    for (const action of this.steps) rewritten(action, from, to)
  }
  private get steps(): FileAction[] {
    return [...this.stack, ...this.ahead, ...(this.#held ?? [])]
  }
  giveUp(action: FileAction) {
    this.stack = this.stack.filter((one) => one !== action)
    this.ahead = this.ahead.filter((one) => one !== action)
  }
  drop(left: FileAction[] = []) {
    const last = this.last
    if (!last) return
    const steps = last.kind === 'many' ? last.steps : [last]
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
    const kept = (action: FileAction) => action.kind !== 'delete' || action.trashId !== trashId
    this.stack = this.stack.flatMap((action): FileAction[] => {
      if (action.kind !== 'many') return kept(action) ? [action] : []
      const steps = action.steps.filter(kept)
      return steps.length ? [{ kind: 'many' as const, steps }] : []
    })
  }
  get label(): string | null {
    return labelOf(this.last)
  }
  get canRedo(): boolean {
    return this.next !== undefined
  }
}
function labelOf(action: FileAction | undefined): string | null {
  if (!action) return null
  switch (action.kind) {
    case 'move':
      return `Undo moving ${shownName(nameOf(action.to))}`
    case 'rename':
      return `Undo renaming ${shownName(nameOf(action.to))}`
    case 'delete':
      return `Undo deleting ${shownName(nameOf(action.path))}`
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
      return outsideLabel(action.steps)
    case 'keep':
      return 'Undo the move'
    case 'many': {
      const [first] = action.steps
      if (!action.steps.every((one) => one.kind === first?.kind)) return labelOf(first)
      if (first?.kind === 'delete') return 'Undo the deletion'
      if (first?.kind === 'move') return 'Undo the move'
      return labelOf(first)
    }
  }
}
function headingOf(before: FileAction | undefined, step: FileAction): boolean {
  if (step.kind !== 'replace' || before?.kind !== 'rename') return false
  const [only, ...more] = step.notes
  return only !== undefined && !more.length && samePath(only.path, before.to)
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
      return true
    case 'many':
      return action.steps.every((step, at) => doesAgain(step) || headingOf(action.steps[at - 1], step))
    case 'copy':
      return action.made.every((one) => one.from !== undefined)
    case 'outside':
      return true
    case 'merge':
    case 'split':
    case 'extract':
    case 'replace':
    case 'import':
      return false
  }
}
function outsideLabel(steps: readonly OutsideStep[]): string | null {
  const step = steps.find((one) => one.op !== 'replaced')
  if (!step) return null
  switch (step.op) {
    case 'moved': {
      const [only, ...more] = step.pairs
      if (!only || more.length) return 'Undo the move'
      return samePath(folderOf(only.from), folderOf(only.to))
        ? `Undo renaming ${nameOf(only.to)}`
        : `Undo moving ${nameOf(only.to)}`
    }
    case 'copied':
      return 'Undo the copy'
    case 'made':
      return `Undo making ${nameOf(step.path)}`
    case 'trashed':
    case 'replaced': {
      const [only, ...more] = step.tickets
      return only && !more.length ? `Undo deleting ${nameOf(only.path)}` : 'Undo the deletion'
    }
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
