import type { MemoryDisk, runner } from '../src/api'

type Engine = NonNullable<(typeof runner)['engine']>
export async function pageSaves(at: { engine: Engine; disk: MemoryDisk }, path: string, words: string): Promise<void> {
  const id = at.engine.entryAt(path)?.id
  if (id !== undefined) await at.engine.landing(id, null, words)
  await at.disk.typed(path, words)
  await at.engine.foreign(path)
}
