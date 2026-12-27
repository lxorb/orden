import { providePort } from '@orden/contracts'
import { expect, test, vi } from 'vitest'
import { tookOf } from '../../../../test/look'
import { stillWriting, written } from '../../parting/src/api'
import { invoke, invokeArriving, WRITES } from '../../platform/src/api'
import { changeText, type HoldsOpen, hearWrites, writeBytes, writeBytesIfAbsent } from './api'

const shell = { asked: [] as string[], slow: '', answer: undefined as (() => void) | undefined }
providePort('backend.web', {
  invoke: async <T>(command: string) => {
    if (command === shell.slow) await new Promise<void>((done) => (shell.answer = done))
    shell.asked.push(command)
    if (command === 'write_note' || command === 'write_bytes') return tookOf(command) as T
    return (command === 'look_note' ? { kind: 'text', text: 'old\n', token: '1' } : null) as T
  },
})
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
    'write_picked',
    () => writeBytes('/s/b.png', bytes, 'picked'),
  ],
])('the quit waits for a change to %s', async (_which, slow, last, change) => {
  Object.assign(shell, { asked: [], slow, answer: undefined })
  const changing = change()
  const quit = written().then(() => [...shell.asked])
  await vi.waitFor(() => expect(shell.answer).toBeDefined())
  expect(stillWriting()).toBe(true)
  shell.answer?.()
  expect(await quit).toContain(last)
  await changing
})
test('the quit waits for a change to a note that is open, while the version before it is still being kept', async () => {
  Object.assign(shell, { asked: [], slow: 'snapshot_note', answer: undefined })
  let saved = false
  const note = { text: 'old\n', dirty: false, live: { since: () => null }, edited: () => undefined }
  const open = {
    documentAt: () => note,
    saveNow: () => Promise.resolve({ kind: 'written' }).finally(() => (saved = true)),
  } as unknown as HoldsOpen
  const changing = changeText(open, '/s/Plan.md', () => 'new\n', { keep: true })
  const quit = written().then(() => saved)
  await vi.waitFor(() => expect(shell.answer).toBeDefined())
  expect(stillWriting()).toBe(true)
  shell.answer?.()
  expect(await quit).toBe(true)
  await changing
})
test('the quit waits for every write from the call to its answer, also one that sync sends, and not for a read', async () => {
  shell.slow = ''
  const waitedFor = async (send: typeof invoke, command: string) => {
    const answer = (send as (command: string, args: object) => Promise<unknown>)(command, {}).catch(() => undefined)
    const during = stillWriting()
    await Promise.all([answer, written()])
    return during && !stillWriting()
  }
  for (const send of [invoke, invokeArriving]) {
    for (const command of Object.keys(WRITES))
      expect([command, await waitedFor(send, command)]).toEqual([command, true])
    expect(await waitedFor(send, 'read_note')).toBe(false)
  }
})
