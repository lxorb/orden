import { ChangedSince, needPort, wasOf, type Read } from '@orden/contracts'
import {
  invokeArriving,
  keepVersion,
  look,
  oneWriteAt,
  removedOver,
  saidElsewhere,
  turnsAt,
  writeArrivedOver,
} from '../../platform/src/api'

export class NotWritten extends Error {
  constructor(
    readonly path: string,
    cause: unknown,
  ) {
    super(cause instanceof Error ? cause.message : String(cause))
  }
}
type Writing = <W>(work: () => Promise<W>) => Promise<W>
function inTurn<T>(path: string, run: (write: Writing) => Promise<T>): Promise<T> {
  return needPort('sync.workspace').holdingWrites(
    path,
    () => oneWriteAt(path, (turn) => run((work) => turn.write(work))),
    () => Promise.reject(new ChangedSince(path)),
  )
}
export const renaming = (from: string, to: string): Promise<void> =>
  turnsAt([from, to], (turn) => turn.write(() => invokeArriving('rename_note', { from, to, arrived: true })))
export async function writeDown(path: string, content: string, was: Read) {
  await inTurn(path, async (write) => {
    if (was.kind === 'text' && was.text !== content && was.text.trim()) await keepVersion(path, was.text)
    await write(() => writeArrivedOver(path, content, wasOf(was))).catch((error: unknown) => {
      throw error instanceof ChangedSince ? error : new NotWritten(path, error)
    })
    saidElsewhere(path, content)
  })
}
export const writeOver = async (path: string, content: string) => writeDown(path, content, await look(path))
export const removedAsRead = (path: string, was: Read, to: 'gone' | 'bin', how?: { arrived: true }) =>
  inTurn(path, (write) => write(() => removedOver(path, was, to, how)))
