import { absurd, type Read } from '@orden/contracts'
import { invokeArriving, look, writeArrived } from '../../platform/src/api'

export class NotWritten extends Error {
  constructor(
    readonly path: string,
    cause: unknown,
  ) {
    super(cause instanceof Error ? cause.message : String(cause))
  }
}
const known = (was: string | null): Read => (was === null ? { kind: 'gone' } : { kind: 'text', text: was })
export async function writeDown(path: string, content: string, was?: string | null) {
  const seen = was === undefined ? await look(path) : known(was)
  switch (seen.kind) {
    case 'text':
      if (seen.text !== content && seen.text.trim()) {
        await invokeArriving('snapshot_note', { path, content: seen.text }).catch(() => undefined)
      }
      break
    case 'unread':
      await invokeArriving('trash_item', { path, kind: 'note', alone: true, arrived: true }).catch((error: unknown) => {
        throw new NotWritten(path, error)
      })
      break
    case 'gone':
      break
    default:
      absurd(seen)
  }
  await writeArrived(path, content).catch((error: unknown) => {
    throw new NotWritten(path, error)
  })
}
