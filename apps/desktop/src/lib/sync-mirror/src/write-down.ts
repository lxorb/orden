import { asSeen, ChangedSince, needPort, type Read } from '@orden/contracts'
import { invokeArriving, look, oneWriteAt, turnsAt, writeArrivedInTurn } from '../../platform/src/api'

export class NotWritten extends Error {
  constructor(
    readonly path: string,
    cause: unknown,
  ) {
    super(cause instanceof Error ? cause.message : String(cause))
  }
}
type Writing = <W>(work: () => Promise<W>) => Promise<W>
function whileFound<T>(
  path: string,
  still: (now: Read) => boolean,
  run: (now: Read, write: Writing) => Promise<T>,
): Promise<T> {
  const changed = () => Promise.reject(new ChangedSince(path))
  return needPort('sync.workspace').holdingWrites(
    path,
    () =>
      oneWriteAt(path, async (turn) => {
        const now = await look(path)
        if (!still(now)) throw new ChangedSince(path)
        return run(now, (work) => turn.write(work))
      }),
    changed,
  )
}
export const whileAsSeen = <T>(path: string, was: Read, run: (now: Read, write: Writing) => Promise<T>): Promise<T> =>
  whileFound(path, (now) => asSeen(now, was), run)
export const renaming = (from: string, to: string): Promise<void> =>
  turnsAt([from, to], (turn) => turn.write(() => invokeArriving('rename_note', { from, to, arrived: true })))
export async function writeDown(path: string, content: string, was: Read) {
  await whileAsSeen(path, was, async (now, write) => {
    if (now.kind === 'text' && now.text !== content && now.text.trim()) {
      await invokeArriving('snapshot_note', { path, content: now.text }).catch(() => undefined)
    }
    await write(() => writeArrivedInTurn(path, content)).catch((error: unknown) => {
      throw new NotWritten(path, error)
    })
  })
}
export async function writeOver(path: string, content: string) {
  const seen = await look(path)
  if (seen.kind !== 'unread') return writeDown(path, content, seen)
  const notWritten = (error: unknown) => {
    throw new NotWritten(path, error)
  }
  await whileFound(
    path,
    (now) => now.kind === 'unread',
    async (_now, write) => {
      await write(() => invokeArriving('trash_item', { path, kind: 'note', alone: true, arrived: true })).catch(
        notWritten,
      )
      await write(() => writeArrivedInTurn(path, content)).catch(notWritten)
    },
  )
}
