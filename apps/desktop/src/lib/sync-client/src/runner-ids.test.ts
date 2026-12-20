import '../../sync-ports'
import { describe, expect, test, vi } from 'vitest'
import type { Engine } from './engine'

vi.stubGlobal('localStorage', {
  length: 0,
  key: () => null,
  getItem: () => null,
  setItem: () => undefined,
  removeItem: () => undefined,
})
const { idIn, runner } = await import('./runner.svelte')
function engine(role: string | null, entry: { id: string } | null, inside = true): Engine {
  return {
    placed: () => (inside ? { space: { row: { role } }, path: 'Notepad.application' } : null),
    entryAt: () => entry,
  } as unknown as Engine
}
describe('the id sync gave a file', () => {
  test('is said with whether its space is the reader’s own, or why there is none', () => {
    const path = '/s/Notepad.application'
    expect(idIn(engine('owner', { id: 'a1' }), path, true)).toEqual({ id: 'a1', own: true })
    expect(idIn(engine(null, { id: 'a1' }), path, true)).toEqual({ id: 'a1', own: true })
    expect(idIn(engine('write', { id: 'a1' }), path, true)).toEqual({ id: 'a1', own: false })
    expect(idIn(engine('owner', null), path, true)).toEqual({ none: 'untaken' })
    expect(idIn(engine('owner', null, false), path, true)).toEqual({ none: 'outside' })
    expect(idIn(engine('owner', null, false), path, false)).toEqual({ none: 'not-running' })
  })
})
describe('the space sync keeps for a folder', () => {
  test('is found under any spelling of that folder', async () => {
    const spaces = new Map([['s1', { id: 's1', row: { root: 'C:\\Users\\Ada\\Orden\\Notes', role: 'read' } }]])
    runner.runs({
      core: { spaces, store: { close: () => Promise.resolve() } },
      awayAt: () => null,
      quit: () => Promise.resolve(),
      stop: () => undefined,
    } as never)
    expect(runner.remoteIdFor('C:/Users/Ada/Orden/Notes')).toBe('s1')
    expect(runner.roleKept('C:/Users/Ada/Orden/Notes/')).toBe('read')
    expect(runner.remoteIdFor('C:/Users/Ada/Orden/Other')).toBeNull()
    await runner.stop()
    expect(runner.remoteIdFor('C:/Users/Ada/Orden/Notes')).toBeNull()
  })
})
