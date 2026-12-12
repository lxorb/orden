import { invokeArriving, writeArrived } from '../../platform/src/api'

export class NotWritten extends Error {
  constructor(
    readonly path: string,
    cause: unknown,
  ) {
    super(cause instanceof Error ? cause.message : String(cause))
  }
}
export async function writeDown(path: string, content: string, was?: string | null) {
  const previous = was === undefined ? await invokeArriving<string>('read_note', { path }).catch(() => null) : was
  if (previous !== null && previous !== content && previous.trim()) {
    await invokeArriving('snapshot_note', { path, content: previous }).catch(() => undefined)
  }
  await writeArrived(path, content).catch((error: unknown) => {
    throw new NotWritten(path, error)
  })
}
