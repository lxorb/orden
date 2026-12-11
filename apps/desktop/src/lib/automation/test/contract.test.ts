import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test, vi } from 'vitest'

const held = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (key: string) => held.get(key) ?? null,
  setItem: (key: string, value: string) => void held.set(key, value),
  removeItem: (key: string) => void held.delete(key),
  key: (index: number) => [...held.keys()][index] ?? null,
  get length() {
    return held.size
  },
  clear: () => held.clear(),
})
const api = await import('../src/api')
const HERE = join(import.meta.dirname, '..')
const SRC = join(HERE, 'src')
function sources(folder: string): string[] {
  return readdirSync(folder).flatMap((name) => {
    const path = join(folder, name)
    if (statSync(path).isDirectory()) return sources(path)
    return /\.(ts|svelte)$/.test(name) && !name.includes('.test.') ? [path] : []
  })
}
describe('the module stands on its own', () => {
  test('no file under src names a feature: pages, PDFs and chat links come through contracts', () => {
    const named = sources(SRC).filter((file) =>
      /\/(?:agents|chats-client|pdf|web-tab)\/src\//.test(readFileSync(file, 'utf8')),
    )
    expect(named).toEqual([])
  })
  test('the api leaves the start and the acts behind doors', () => {
    const text = readFileSync(join(SRC, 'api.ts'), 'utf8')
    expect(text).not.toMatch(/from '\.\/(?:start|acts|verbs|moving)'/)
    for (const door of [api.automationStart, api.automationActs, api.automationMoving]) {
      expect(typeof door).toBe('function')
    }
  })
})
describe('who asks', () => {
  test('nobody named is the reader, and an agent keeps only what it was granted', () => {
    expect(api.callerOf(undefined)).toBe(api.READER)
    const caller = api.callerOf({ id: 'a1', name: 'Scout', scopes: ['tree', 7] }, 'thread-1')
    expect(caller.agent?.scopes).toEqual(['tree'])
    expect(api.threadSpaceOf(caller)).toBeNull()
  })
  test('a built-in grant carries its chat, any other grant or a mode no chat has carries none', () => {
    const grant = { id: 'orden-anthropic', name: 'Claude', mode: 'unsupervised', built_in: true }
    const chat = { mode: 'plan', without: ['edit_note', 4], only: ['read_note'], space: 'Work' }
    expect(api.callerOf({ ...grant, chat })).toHaveProperty('chat', {
      mode: 'plan',
      without: ['edit_note'],
      only: ['read_note'],
      space: 'Work',
    })
    expect(api.callerOf({ ...grant, chat: { mode: 'plan', without: [], only: [], space: '' } })).toHaveProperty(
      'chat',
      {
        mode: 'plan',
        only: [],
      },
    )
    expect(api.callerOf({ ...grant, chat: { mode: 'write everything' } })).not.toHaveProperty('chat')
    expect(api.callerOf({ ...grant, chat_mode: 'plan' })).not.toHaveProperty('chat')
    expect(api.callerOf(grant)).not.toHaveProperty('chat')
    expect(api.callerOf({ id: 'claude-code', mode: 'unsupervised', chat })).not.toHaveProperty('chat')
  })
  test('a refusal carries its code and says why twice', () => {
    expect(api.refusal('no_such_command', 'gone')).toEqual({
      ok: false,
      status: 'error',
      code: 'no_such_command',
      message: 'gone',
      error: 'gone',
    })
  })
  test('the words of a call read as text or as yes', () => {
    expect(api.said({ path: ' Plan.md ' }, 'path')).toBe('Plan.md')
    expect(api.yes({ open: 'true' }, 'open')).toBe(true)
  })
})
describe('moving a note', () => {
  test('a markdown note keeps its extension where it goes', async () => {
    const { movedPath } = await api.automationMoving()
    expect(movedPath('Plan.md', 'Work/Later')).toBe('Work/Later.md')
  })
})
describe('an export among the palette rows', () => {
  test('is a row named export-, and the agents-may rules count it as reading the note in front and every space', () => {
    expect(['export-pdf', 'export-space', 'export', 'import', 'reformat'].filter(api.isExport)).toEqual([
      'export-pdf',
      'export-space',
    ])
    const shut = { front: false, space: true, everywhere: true }
    expect(api.keptFromAgents('export-pdf', shut)).toContain('in front')
    expect(api.keptFromAgents('export-pdf', { front: true, space: true, everywhere: false })).toContain(
      'protected from agents',
    )
    expect(api.reachesEverySpace('export-pdf')).toBe(true)
    expect(api.undoes('export-pdf')).toBe(false)
  })
})
