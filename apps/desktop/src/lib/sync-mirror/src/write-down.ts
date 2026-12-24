import { ChangedSince, needPort, wasOf, type Read } from '@orden/contracts'
import { keptBeside } from '@orden/markdown/paths'
import {
  answered,
  invokeArriving,
  look,
  oneWriteAt,
  removedOver,
  saidElsewhere,
  versionKept,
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
const holding = <T>(path: string, run: () => Promise<T>): Promise<T> =>
  needPort('sync.workspace').holdingWrites(path, run, () => Promise.reject(new ChangedSince(path)))
export const renaming = (from: string, to: string): Promise<void> =>
  answered([from, to], () => invokeArriving('rename_note', { from, to, arrived: true }))
export async function writeDown(path: string, content: string, was: Read, keep: typeof versionKept = versionKept) {
  await holding(path, () =>
    oneWriteAt(path, async (turn) => {
      if (was.kind === 'text' && was.text !== content) await keep(path, was.text)
      await turn.write(() => writeArrivedOver(path, content, wasOf(was)))
      saidElsewhere(path, content)
      needPort('sync.workspace').wordsArrived(path, content)
    }),
  ).catch((error: unknown) => {
    throw error instanceof ChangedSince ? error : new NotWritten(path, error)
  })
}
export const keepBeside = (path: string, theirs: string): Promise<true> =>
  keptBeside(path, async (at) => {
    try {
      await writeDown(at, theirs, { kind: 'gone' })
      return true
    } catch (error) {
      if (!(error instanceof ChangedSince)) throw error
    }
    const held = await look(at)
    return held.kind === 'text' && held.text === theirs ? true : null
  })
export const removedAsRead = (path: string, was: Read, to: 'gone' | 'bin', how?: { arrived: true }) =>
  holding(path, () => answered([path], () => removedOver(path, was, to, how)))
