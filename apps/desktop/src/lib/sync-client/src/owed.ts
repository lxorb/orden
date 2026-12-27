import type { SyncFileOp } from '@orden/contracts'
import { owed, type OwedRow } from '../../held-database/src/api'
import { pathKey, within } from '../../platform/src/api'
import { changesNow } from './changing'

export type Owing = { kind: 'wrote' | 'changed'; path: string } | { kind: 'op'; op: SyncFileOp; entry?: string }
export const owedSync = owed<Owing>('sync')
export const acting = owed<Owing>('sync-act')
export const leaves = (what: Owing): string[] =>
  what.kind !== 'op' || what.op.op === 'created' ? [] : [what.op.op === 'moved' ? what.op.from : what.op.path]
export async function leftBy(who: string, path: string): Promise<boolean> {
  const told = [...(await acting.of(who)), ...(await owedSync.of(who))].flatMap(({ value }) => leaves(value))
  return told.some((left) => within(pathKey(left), pathKey(path)) !== null)
}
export async function owedBy(who: string): Promise<OwedRow<Owing>[]> {
  const acts = await acting.of(who)
  const now = await changesNow(who)
  const said = await owedSync.of(who)
  const known = new Set([...now, ...said.map(({ by }) => by[2])])
  return [...said, ...acts.filter(({ by }) => !known.has(by[2]))].sort((a, b) => a.at - b.at)
}
export async function takeOwed(
  engine: {
    foreign(path: string): Promise<void>
    entryAt(path: string): { id: string } | null
    heldAt(path: string): { id: string } | null
  },
  what: Owing,
  follow: (op: SyncFileOp) => unknown,
): Promise<void> {
  if (what.kind !== 'op') {
    await engine.foreign(what.path)
    return
  }
  const { op } = what
  if (op.op !== 'created' && op.kind !== 'space') {
    const there = op.op === 'moved' ? engine.entryAt(op.from) : engine.heldAt(op.path)
    if (!there || (what.entry !== undefined && there.id !== what.entry)) return
  }
  await follow(op)
  if (op.op === 'moved' && op.kind === 'file') await engine.foreign(op.to)
}
