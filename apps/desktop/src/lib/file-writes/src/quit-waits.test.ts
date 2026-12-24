import { expect, test, vi } from 'vitest'
import { written } from '../../parting/src/api'
import type { HoldsOpen } from './api'

const shell = vi.hoisted(() => ({ asked: [] as string[], slow: '', answer: (): void => undefined }))
vi.mock('../../platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/tauri')>()),
  invoke: async (command: string) => {
    if (command === shell.slow) await new Promise<void>((done) => (shell.answer = done))
    shell.asked.push(command)
    return command === 'look_note' ? { kind: 'text', text: 'old\n', token: '1' } : null
  },
}))
const { changeText, hearWrites, writeBytes, writeBytesIfAbsent } = await import('./api')
const NOTHING_OPEN: HoldsOpen = { documentAt: () => null, saveNow: () => Promise.reject(new Error('no note is open')) }
const bytes = new Uint8Array([1])
hearWrites({
  there: () =>
    shell.slow === 'path_exists' ? new Promise((done) => (shell.answer = () => done(false))) : Promise.resolve(false),
  made: () => Promise.resolve(),
  wrote: () => undefined,
})
test.each([
  [
    'a note that is not open, while its file is still being read',
    'look_note',
    'write_note',
    () => changeText(NOTHING_OPEN, '/s/Plan.md', () => 'new\n'),
  ],
  [
    'a file, while its folder is still being made',
    'create_folder',
    'write_bytes',
    () => writeBytesIfAbsent('/s/a/b.png', bytes),
  ],
  [
    'a file, while it is still being asked whether it is there',
    'path_exists',
    'write_bytes',
    () => writeBytes('/s/b.png', bytes),
  ],
])('the quit waits for a change to %s', async (_which, slow, last, change) => {
  Object.assign(shell, { asked: [], slow, answer: undefined })
  const changing = change()
  const quit = written().then(() => [...shell.asked])
  await vi.waitFor(() => expect(shell.answer).toBeDefined())
  shell.answer()
  expect(await quit).toContain(last)
  await changing
})
