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
const gates = await import('../src/api')
const { shownOf } = await import('../src/gates.svelte')
describe('the kinds and the experiments that are on', () => {
  test('the gated kinds stay chosen whatever is hidden, the rest follow the hidden list', () => {
    expect(gates.chosenOn('pass', ['pass'])).toBe(true)
    expect(gates.chosenOn('canvas', ['canvas'])).toBe(false)
    expect(shownOf(['note', 'canvas'], ['note', 'canvas'])).toEqual(['note'])
  })
  test('an experiment is on only while the experimental switch is on too', () => {
    gates.hiddenKinds.change(() => [gates.TIME_WORD])
    expect(gates.timeOn()).toBe(false)
    expect(gates.timeOn('track')).toBe(true)
    expect([gates.todosOn('todo'), gates.todosOn('orden'), gates.todosOn('notes'), gates.todosOn('track')]).toEqual([
      true,
      true,
      false,
      false,
    ])
    expect(gates.timeOn('notes')).toBe(false)
    gates.hiddenKinds.change(() => [gates.EXPERIMENTAL_WORD, gates.TIME_WORD, gates.BASES_WORD])
    expect(gates.experimentalOn()).toBe(true)
    expect(gates.timeOn()).toBe(true)
    expect(gates.basesOn()).toBe(true)
    expect(gates.chatsOn()).toBe(false)
    expect(gates.chatsOn('chat')).toBe(true)
    expect(gates.chatsOn('notes')).toBe(false)
  })
  test('the hidden list comes back from what was kept', () => {
    localStorage.setItem(gates.KINDS_KEY, JSON.stringify(['canvas']))
    gates.hiddenKinds.restore()
    expect(gates.hiddenKinds.hidden).toEqual(['canvas'])
    expect(gates.hiddenKinds.offers('canvas')).toBe(false)
    expect(gates.hiddenKinds.offers('note')).toBe(true)
  })
})
