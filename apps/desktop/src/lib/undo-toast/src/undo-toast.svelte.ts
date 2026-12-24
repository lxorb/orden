import { type FileAction, headOf, type OutsideStep, startsAs } from '../../file-undo/src/api'
import { Standing } from '../../ui-kit/src/api'

export type Said = 'done' | 'scheduled' | 'moved' | 'deleted'
export const UNDO_WORDS = {
  delete: 'Deleted',
  move: 'Moved',
  archive: 'Archived',
  unarchive: 'Unarchived',
  done: 'Completed',
  scheduled: 'Scheduled',
  moved: 'Moved',
  deleted: 'Deleted',
} as const
const told = new WeakMap<FileAction, Said>()
type Offered = FileAction
type Told = 'delete' | 'move' | 'archive' | 'unarchive' | Said
function toldOf(action: Offered): Told {
  const one = headOf(action)
  if (one.kind === 'replace') return told.get(one) ?? 'done'
  if (one.kind === 'outside') return OUTSIDE_TOLD[one.op] ?? 'move'
  return one.kind as Exclude<Told, Said>
}
const OUTSIDE_TOLD: Partial<Record<OutsideStep['op'], 'delete' | 'move'>> = { trashed: 'delete', moved: 'move' }
function offered(action: FileAction): boolean {
  action = headOf(action)
  return (
    action.kind === 'delete' ||
    action.kind === 'move' ||
    action.kind === 'archive' ||
    action.kind === 'unarchive' ||
    (action.kind === 'replace' && told.has(action)) ||
    (action.kind === 'outside' && action.op in OUTSIDE_TOLD)
  )
}
export function nextBatch(
  batch: readonly FileAction[],
  fresh: readonly FileAction[],
  stack: readonly FileAction[],
): Offered[] {
  let next = batch.filter((action) => offered(action) && stack.includes(action))
  for (const action of fresh) {
    if (!offered(action)) next = []
    else if (next[0] && toldOf(next[0]) === toldOf(action)) next = [...next, action]
    else next = [action]
  }
  const top = stack.at(-1)
  return top !== undefined && next.at(-1) === top ? next : []
}
interface Undoable {
  readonly undone: { readonly stack: readonly FileAction[]; readonly last: FileAction | undefined }
  undoFileAction(only?: FileAction): Promise<void>
}
interface Own {
  readonly said: Said
  readonly undo: () => unknown
  readonly stands: () => boolean
}
const isOwn = (up: Own | readonly Offered[] | null): up is Own => up !== null && 'said' in up
class UndoToast extends Standing<Own | readonly Offered[]> {
  private seen = new WeakSet<FileAction>()
  get own(): Own | null {
    return isOwn(this.now) ? this.now : null
  }
  get batch(): readonly Offered[] {
    return this.now && !isOwn(this.now) ? this.now : []
  }
  get kind(): Told | null {
    if (this.own) return this.own.said
    const first = this.batch[0]
    return first ? toldOf(first) : null
  }
  offer(said: Said, undo: () => unknown, stands: () => boolean = () => true) {
    this.only({ said, undo, stands })
  }
  tell(action: FileAction, said: Said, stack: readonly FileAction[]) {
    told.set(headOf(action), said)
    if (stack.at(-1) !== action) return
    const first = this.batch[0]
    const along = first && toldOf(first) === said && stack.includes(first)
    this.only(along ? [...this.batch, action] : [action])
  }
  heard(stack: readonly FileAction[]) {
    const fresh = stack.filter((action) => !this.seen.has(action))
    for (const action of fresh) this.seen.add(action)
    const next = nextBatch(this.batch, fresh, stack)
    if (fresh.length || next.length !== this.batch.length) this.only(...(next.length ? [next] : []))
  }
  async undo(from: Undoable) {
    const own = this.own
    if (own) {
      this.dismiss()
      await own.undo()
      return
    }
    const batch = this.batch
    this.dismiss()
    for (const action of [...batch].reverse()) {
      if (!startsAs(from.undone.last, action)) return
      await from.undoFileAction(action)
    }
  }
}
export const undoToast = new UndoToast({ stands: (up) => !isOwn(up) || up.stands() })
