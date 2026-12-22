import { expect, test, vi } from 'vitest'
import { providePort } from '@orden/contracts'

vi.mock('../../platform/src/api', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../platform/src/api')>()
  return { ...real, oneWriteAt: (path: string) => Promise.reject(new real.Unanswered(path)) }
})
const { NotWritten, writeDown } = await (await import('./api')).writingDown()
test('a note whose write never answers is told to the pass as not written, so the pass goes on to the next', async () => {
  providePort('sync.workspace', { holdingWrites: (_: string, run: () => unknown) => run() } as never)
  await expect(writeDown('/s/a.md', 'b', { kind: 'unread' })).rejects.toBeInstanceOf(NotWritten)
})
