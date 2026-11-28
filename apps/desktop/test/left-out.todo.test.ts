import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, test, vi } from 'vitest'
import { keyHint, keyPressed, portProvided, todoNotes } from '@orden/contracts'
import { leftOut } from '../app-build'

const held = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (key: string) => held.get(key) ?? null,
  setItem: (key: string, value: string) => void held.set(key, value),
  removeItem: (key: string) => void held.delete(key),
})
const opened = vi.hoisted(() => [] as string[])
vi.mock('../src/lib/platform/src/api', async (original) => ({
  ...(await original<typeof import('../src/lib/platform/src/api')>()),
  openOwn: (url: string) => {
    opened.push(url)
    return Promise.resolve(true)
  },
}))
const LIB = join(fileURLToPath(new URL('..', import.meta.url)), 'src', 'lib')
await import('../src/lib/sync-base-ports')
await import('../src/lib/no-workspace-ports')
const { todosOn, timeOn } = await import('../src/lib/gates/src/api')
const { noteLink, openNote } = await import('../src/lib/tasks-views/src/notes')
const { isOwnLink } = await import('../src/lib/platform/src/api')
describe('Orden Todo, which is the account’s todos and nothing else (#2286)', () => {
  test('has todos on and the time tracker off', () => {
    expect(__ORDEN_APP__).toBe('todo')
    expect(todosOn()).toBe(true)
    expect(timeOn()).toBe(false)
  })
  test('has no shortcuts and no notes, so a row takes no key and a linked note is a link into Orden Notes', async () => {
    expect(portProvided('keys')).toBe(false)
    expect(keyPressed('tree.delete', { key: 'Delete' })).toBe(false)
    expect(keyHint('tree.delete')).toBeUndefined()
    expect(todoNotes()).toBe(null)
    expect(noteLink('Plan')).toBe('orden://open?path=Plan')
    await openNote('Trip plans#Packing')
    expect(opened).toEqual(['orden://open?path=Trip%20plans'])
    expect(
      ['orden://open?path=x', 'orden-todo://list', 'https://orden.so', 'javascript:alert(1)'].map(isOwnLink),
    ).toEqual([true, true, false, false])
    expect(portProvided('sync.pairing')).toBe(false)
  })
  test('reads its account through the port every app has, which is all the todo store asks for', () => {
    expect(portProvided('sync.account')).toBe(true)
    expect(portProvided('sync.storage')).toBe(true)
  })
  test('marks its shell painted, loads no workspace, and is named in the one list the build reads', () => {
    const entry = readFileSync(join(LIB, '..', 'todo.ts'), 'utf8')
    expect(entry).toContain("markPainted('shell painted')")
    expect(entry).toContain("import './lib/no-workspace-ports'")
    expect(entry).not.toMatch(/\/(workspace-ports|features|start)'/)
    for (const name of [
      'workspace',
      'documents',
      'editor',
      'tab-strip',
      'panes',
      'terminal',
      'web-tab',
      'chats-client',
    ])
      expect(leftOut('todo'), name).toContain(name)
    const views = JSON.parse(readFileSync(join(LIB, 'tasks-views', 'module.json'), 'utf8')) as { dependsOn: string[] }
    for (const name of ['workspace', 'shortcuts', 'link-index']) expect(views.dependsOn, name).not.toContain(name)
  })
})
