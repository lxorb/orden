import { expect, test, vi } from 'vitest'
import { keyHint, keyPressed, portProvided, todoNotes } from '@orden/contracts'
import { memoryStorage } from './disk'

vi.stubGlobal('localStorage', memoryStorage())
const opened: string[] = []
vi.mock('../src/lib/platform/src/api', async (original) => ({
  ...(await original<typeof import('../src/lib/platform/src/api')>()),
  openOwn: (url: string) => Promise.resolve(opened.push(url) > 0),
}))
await import('../src/lib/sync-base-ports')
await import('../src/lib/no-workspace-ports')
const { todosOn, timeOn } = await import('../src/lib/gates/src/api')
const { openNote } = await import('../src/lib/tasks-views/src/notes')
const { isOwnLink } = await import('../src/lib/platform/src/api')
test('Orden Todo is the todos of the account: no time tracker, no keys, no pairing', () => {
  expect([__ORDEN_APP__, todosOn(), timeOn()]).toEqual(['todo', true, false])
  expect([keyPressed('tree.delete', { key: 'Delete' }), keyHint('tree.delete')]).toEqual([false, undefined])
  const ports = ['sync.account', 'sync.storage', 'sync.pairing', 'keys'] as const
  expect(ports.map((one) => portProvided(one))).toEqual([true, true, false, false])
})
test('a note linked from a todo there opens in Orden Notes, by a link only Orden takes', async () => {
  expect(todoNotes()).toBe(null)
  await openNote('Trip plans#Packing')
  expect(opened).toEqual(['orden://open?path=Trip%20plans'])
  expect(
    ['orden://open?path=x', 'orden-todo://list', 'https://orden.so', 'javascript:alert(1)'].map(isOwnLink),
  ).toEqual([true, true, false, false])
})
