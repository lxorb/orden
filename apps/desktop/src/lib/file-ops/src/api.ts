import type { Cause, SyncFileHolder, SyncFileKind, SyncFileOp } from '@orden/contracts'
import { log, relativeTo, samePath, within } from '../../platform/src/api'

export type Kind = SyncFileKind
export type FileOp = SyncFileOp
export type Follower = (op: FileOp, cause?: Cause | null) => unknown
export type Doer = (op: FileOp, run: () => Promise<unknown>) => Promise<void>
type HoldsOne = (where: () => string | null, run: (at: string) => Promise<void>) => Promise<void>
export async function heldEach(one: HoldsOne, ...[wheres, run]: Parameters<SyncFileHolder>): Promise<void> {
  const held: (string | null)[] = []
  const goesOn = async (at: string | null): Promise<void> => {
    held.push(at)
    await Promise.resolve()
    await next()
  }
  const next = async (): Promise<void> => {
    const turn = held.length
    const where = wheres[turn]
    if (!where) return run(held)
    await one(where, goesOn)
    if (held.length === turn) await goesOn(null)
  }
  await next()
}
export class FileOps {
  private readonly followers = new Set<Follower>()
  private doer: Doer | null = null
  holdingAll: SyncFileHolder = (wheres, run) => run(wheres.map((where) => where()))
  holding(where: () => string | null, run: (at: string) => Promise<void>): Promise<void> {
    return this.holdingAll([where], async ([at = null]) => {
      if (at !== null) await run(at)
    })
  }
  doneBy(doer: Doer): () => void {
    this.doer = doer
    return () => {
      if (this.doer === doer) this.doer = null
    }
  }
  async doing(op: FileOp, run: () => Promise<unknown>): Promise<void> {
    if (this.doer) await this.doer(op, run)
    else await run()
  }
  follow(follower: Follower): () => void {
    this.followers.add(follower)
    return () => this.followers.delete(follower)
  }
  async tell(ops: FileOp | readonly FileOp[], cause?: Cause | null): Promise<void> {
    const waiting: Promise<unknown>[] = []
    for (const op of [ops].flat())
      for (const follower of this.followers) {
        try {
          const left = follower(op, cause)
          if (left instanceof Promise) waiting.push(left.catch((error: unknown) => failed(op, error)))
        } catch (error) {
          failed(op, error)
        }
      }
    await Promise.all(waiting)
  }
}
function failed(op: FileOp, error: unknown) {
  log('error', `a store did not follow ${op.op} ${op.op === 'moved' ? op.from : op.path}: ${String(error)}`)
}
export interface KeptByPath {
  moved?(from: string, to: string, root: string | null, into?: string | null): void
  gone?(path: string, root: string | null, back?: string): unknown
  cameBack?(path: string, root: string | null, back: string): unknown
  spaceMoved?(from: string, to: string): void
  forget?(root: string, back?: string): unknown
}
export const keeping =
  (store: KeptByPath): Follower =>
  (op): unknown => {
    if (op.op === 'removed') {
      if (op.kind === 'space') return store.forget?.(op.path, op.back)
      return store.gone?.(op.path, op.root, op.back)
    } else if (op.op === 'moved') {
      if (op.kind === 'space') store.spaceMoved?.(op.from, op.to)
      else store.moved?.(op.from, op.to, op.root, op.into === undefined ? op.root : op.into)
    } else if (op.back) {
      return store.cameBack?.(op.path, op.root, op.back)
    }
    return undefined
  }
export const outlives = (op: FileOp, path: string): boolean =>
  op.op !== 'removed' || op.kind !== 'space' || !!op.back || within(op.path, path) === null
export const doneElsewhere = (op: FileOp) => op.heard === true && !op.watched
export function keepingShared(store: KeptByPath): Follower {
  const kept = keeping(store)
  return (op) => (doneElsewhere(op) ? undefined : kept(op))
}
export interface Moving {
  root: string
  was: string
  there: string
  now: string | null
  across: boolean
}
export function moving(from: string, to: string, root: string, into?: string | null): Moving {
  const there = into ?? root
  const now = within(there, to, there)
  return {
    root,
    was: relativeTo(root, from),
    there,
    now,
    across: now === null || !samePath(there, root),
  }
}
export const landed = (at: string, rest: string): string => (at && rest ? `${at}/${rest}` : at || rest)
export function parted<T>(held: Readonly<Record<string, T>>, at: string, root: string) {
  const left: [string, T][] = []
  const went: [string, T][] = []
  for (const [path, one] of Object.entries(held)) {
    const rest = within(at, path, root)
    if (rest === null) left.push([path, one])
    else went.push([rest, one])
  }
  return { left: Object.fromEntries(left), went: Object.fromEntries(went) }
}
