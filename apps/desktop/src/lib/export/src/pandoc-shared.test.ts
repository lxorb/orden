import { providePort, WriteRefused } from '@orden/contracts'
import { expect, test, vi } from 'vitest'

const ran: string[] = []
vi.mock('../../platform/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/api')>()),
  isDesktop: true,
  invoke: (command: string, args?: { output?: string }) => {
    if (command !== 'run_pandoc') return Promise.resolve(false)
    if (args?.output?.startsWith('/theirs/')) return Promise.reject(new WriteRefused(args.output, 'read'))
    ran.push(command)
    return Promise.resolve([])
  },
}))
const { exportPandoc } = await (await import('./api')).exporters()
const { SHARED_TO_READ } = await import('../../platform/src/api')

test('a Pandoc export into a folder shared to be read is told as the folder shared to read and ends there', async () => {
  const said: string[] = []
  providePort('shell.notice', { say: (words: string) => said.push(words) })
  expect(await exportPandoc('# Plan', 'Plan', 'odt', null, () => Promise.resolve('/theirs/Plan.odt'))).toBeUndefined()
  expect(said).toEqual([SHARED_TO_READ])
  expect(ran).toEqual([])
})
