import { asSeen, ChangedSince, needPort, type Read } from '@orden/contracts'
import { invokeArriving, look, oneWriteAt, windows } from '../../platform/src/api'

export class NotWritten extends Error {
  constructor(
    readonly path: string,
    cause: unknown,
  ) {
    super(cause instanceof Error ? cause.message : String(cause))
  }
}
export function whileAsSeen<T>(
  path: string,
  was: Read,
  run: (now: Read, write: <W>(work: () => Promise<W>) => Promise<W>) => Promise<T>,
): Promise<T> {
  const changed = () => Promise.reject(new ChangedSince(path))
  return needPort('sync.workspace').holdingWrites(
    path,
    () =>
      oneWriteAt(path, async (turn) => {
        const now = await look(path)
        if (!asSeen(now, was)) throw new ChangedSince(path)
        return run(now, (work) => turn.write(work))
      }),
    changed,
  )
}
export async function writeDown(path: string, content: string, was: Read) {
  await whileAsSeen(path, was, async (now, write) => {
    if (now.kind === 'text' && now.text !== content && now.text.trim()) {
      await invokeArriving('snapshot_note', { path, content: now.text }).catch(() => undefined)
    }
    await write(async () => {
      await invokeArriving('write_note', { path, content, arrived: true })
      if (!windows.alone) windows.say('words', { path, text: content })
    }).catch((error: unknown) => {
      throw new NotWritten(path, error)
    })
  })
}
export async function writeCopy(path: string, content: string) {
  const seen = await look(path)
  if (seen.kind !== 'unread') return writeDown(path, content, seen)
  await invokeArriving('trash_item', { path, kind: 'note', alone: true, arrived: true }).catch((error: unknown) => {
    throw new NotWritten(path, error)
  })
  await writeDown(path, content, { kind: 'gone' })
}
