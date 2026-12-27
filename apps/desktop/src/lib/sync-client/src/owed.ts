import type { SyncFileOp } from '@orden/contracts'
import { owed } from '../../held-database/src/api'

export type Owing = { kind: 'wrote' | 'changed'; path: string } | { kind: 'op'; op: SyncFileOp; entry?: string }
export const owedSync = owed<Owing>('sync')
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
