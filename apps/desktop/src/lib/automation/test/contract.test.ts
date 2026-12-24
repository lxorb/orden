import { readFileSync } from 'node:fs'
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
describe('a palette row', () => {
  test('says what it touches: an export reads the note in front and its space, an undo reaches every space', () => {
    const reads = { scope: 'notes.read', front: true, space: true }
    const undoes = { scope: 'tree', space: true, everywhere: true }
    const writes = { scope: 'notes.write', front: true }
    const rows = ['export-pdf', 'export-space', 'export', 'import', 'reformat', 'edit.delete-line', 'undo-file']
    expect(rows.map(api.touchedBy)).toEqual([reads, reads, null, null, writes, writes, undoes])
  })
})
test('an agent is heard on the event the crate emits on', () => {
  const read = (path: string) => readFileSync(join(import.meta.dirname, path), 'utf8')
  const event = /const EVENT: &str = "([^"]+)";/.exec(read('../../../../src-tauri/crates/agents/src/shell.rs'))?.[1]
  expect(read('../src/agent-events.ts')).toContain(`listen<AgentEvent>('${event}',`)
})
const ruleAt = (sites: Record<string, string>, host: string) => api.siteRule(sites, api.siteNamed(host))?.rule ?? null
test('the narrowest site says the rule, and of two spellings of one site the stricter, in any order', () => {
  const said = (...pairs: [string, string][]) =>
    [pairs, [...pairs].reverse()].map((some) => ruleAt(Object.fromEntries(some), 'a.evil.example'))
  expect(said(['evil.example', 'deny'], ['a.evil.example', 'allow'])).toEqual(['allow', 'allow'])
  expect(said(['*.*.evil.example..', 'allow'], ['a.evil.example', 'deny'])).toEqual(['deny', 'deny'])
  expect(said(['Evil.example', 'deny'], ['evil.example', 'allow'])).toEqual(['deny', 'deny'])
  expect(said(['*.evil.example.', 'allow'], ['evil.example', 'agent-store'])).toEqual(['agent-store', 'agent-store'])
  expect(said(['evil.example', 'something new'], ['*.evil.example', 'allow'])).toEqual([
    'something new',
    'something new',
  ])
  expect(ruleAt({ '::1': 'deny' }, '[::1]')).toBe('deny')
})
