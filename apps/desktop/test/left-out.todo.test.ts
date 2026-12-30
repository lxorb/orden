import { expect, test, vi } from 'vitest'
import { keyHint, keyPressed, portProvided, providePort } from '@orden/contracts'

const opened: string[] = []
vi.mock('../src/lib/platform/src/api', () => ({
  openOwn: (url: string) =>
    url.includes('Trip') ? Promise.resolve(void opened.push(url)) : Promise.reject(new Error('no app takes it')),
}))
await import('../src/lib/no-workspace-ports')
const { todosOn, timeOn } = await import('../src/lib/gates/src/api')
const { openNote } = await import('../src/lib/tasks-views/src/notes')
const { isOwnLink } = await import('../src/lib/platform/src/api')
test('Orden Todo is the todos of the account: no time tracker, no keys', () => {
  expect([__ORDEN_APP__, todosOn(), timeOn()]).toEqual(['todo', true, false])
  expect([keyPressed('tree.delete', { key: 'Delete' }), keyHint('tree.delete')]).toEqual([false, undefined])
  expect(portProvided('keys')).toBe(false)
})
test('a note linked from a todo there opens in Orden Notes, by a link only Orden takes, or says that it does not', async () => {
  const said: string[] = []
  providePort('shell.notice', { say: (words) => void said.push(words) })
  await openNote('Trip plans#Packing')
  expect([opened, said]).toEqual([['orden://open?path=Trip%20plans'], []])
  await openNote('Gone')
  expect(said).toEqual(['Could not open Orden.'])
  expect(
    ['orden://open?path=x', 'orden-todo://list', 'https://orden.so', 'javascript:alert(1)'].map(isOwnLink),
  ).toEqual([true, true, false, false])
})
