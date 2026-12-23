import type { SyncFileKind, SyncFileOp } from '@orden/contracts'
import { log, movedTo, relativeTo, samePath, within } from '../../platform/src/api'

export { inFlight, landing, onLanded } from './landing'
export type Kind = SyncFileKind
export type FileOp = SyncFileOp
export type Follower = (op: FileOp) => unknown
export type Doer = (op: FileOp, run: () => Promise<unknown>) => Promise<void>
export class FileOps {
  private readonly followers = new Set<Follower>()
  private doer: Doer | null = null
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
  async tell(op: FileOp): Promise<void> {
    const waiting: Promise<unknown>[] = []
    for (const follower of this.followers) {
      try {
        const left = follower(op)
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
    } else if (op.putBack && op.back) {
      return store.cameBack?.(op.path, op.root, op.back)
    }
    return undefined
  }
export function keepingShared(store: KeptByPath): Follower {
  const kept = keeping(store)
  return (op) => (op.heard && !op.watched ? undefined : kept(op))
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
export const rekeyed = <T>(held: Record<string, T>, { was, now, root }: Moving): Record<string, T> =>
  Object.fromEntries(Object.entries(held).map(([path, one]) => [movedTo(path, was, now ?? '', root) ?? path, one]))
export const keysOutside = <T>(at: string, held: Record<string, T>, root: string): Record<string, T> =>
  Object.fromEntries(Object.entries(held).filter(([path]) => within(at, path, root) === null))
export function carriedKeys<T>(held: Record<string, T>, move: Moving) {
  const { left, went } = carried(
    Object.entries(held),
    move,
    ([path]) => path,
    ([, one], path): [string, T] => [path, one],
  )
  return { left: Object.fromEntries(left), went: Object.fromEntries(went) }
}
export function carried<T>(
  held: Iterable<T>,
  move: Moving,
  pathOf: (one: T) => string | null,
  at: (one: T, path: string) => T,
): { left: T[]; went: T[] } {
  const left: T[] = []
  const went: T[] = []
  for (const one of held) {
    const path = pathOf(one)
    const landed = path === null || !move.was ? null : movedTo(path, move.was, move.now ?? '', move.root)
    if (landed === null) left.push(one)
    else if (move.now !== null) went.push(at(one, landed))
  }
  return { left, went }
}
