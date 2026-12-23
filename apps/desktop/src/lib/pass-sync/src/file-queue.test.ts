import { describe, expect, test } from 'vitest'
import type { QueueRows } from './file-queue'
import { forgottenAttachment, forgottenItemFiles, queuedUpload, waitingFiles } from './file-queue'

type Meta = Awaited<ReturnType<typeof queuedUpload>>
function rows(): QueueRows & { kept: Map<string, unknown>; keep: (meta?: Meta[]) => void } {
  const kept = new Map<string, unknown>()
  return {
    kept,
    read: (key) => Promise.resolve(kept.get(key)),
    keep: (meta = []) => {
      for (const [key, value] of meta) {
        if (value === null) kept.delete(key)
        else kept.set(key, value)
      }
    },
  }
}
describe('the files waiting to be sent', () => {
  test('drop the uploads of items that are gone, but not their deletions', async () => {
    const at = rows()
    at.keep([await queuedUpload(at, 'i', 'f', 1)])
    at.keep((await forgottenAttachment(at, 'v', 'i', 'g')).meta)
    at.keep([await queuedUpload(at, 'j', 'h', 1)])
    at.keep((await forgottenItemFiles(at, ['i'])).meta)
    expect(await waitingFiles(at)).toEqual([
      { item: 'i', file: 'g', parts: 1, gone: 'v' },
      { item: 'j', file: 'h', parts: 1, gone: null },
    ])
  })
  test('read nothing from a broken list', async () => {
    const at = rows()
    at.kept.set('files-waiting', [{ item: 3 }, 'x', { item: 'i', file: 'f', parts: 1, gone: null }])
    expect(await waitingFiles(at)).toEqual([{ item: 'i', file: 'f', parts: 1, gone: null }])
  })
})
