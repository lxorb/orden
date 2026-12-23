import { afterEach, describe, expect, test, vi } from 'vitest'
import { freshAnswer } from '../../../../test/disk'

const order: string[] = []
const said: { kind: string; path: string; text: string }[] = []
let alone = false
let there = false
let appears = false
vi.mock('../../platform/src/tauri', () => ({
  isNative: false,
  invoke: (command: string, args?: { taken?: string; fresh?: string }) => {
    order.push(command)
    if (command === 'look_note') return Promise.resolve({ kind: 'unread' })
    if (command === 'write_note' && appears) there = true
    if (command === 'write_note' && there && args?.taken === 'refuse') return Promise.resolve(null)
    if (command === 'write_note' && args?.fresh !== undefined) return Promise.resolve(freshAnswer(args))
    return Promise.resolve(command === 'path_exists' ? there : undefined)
  },
  joinPath: (dir: string, rest: string) => `${dir}/${rest}`,
}))
vi.mock('../../link-index/src/api', () => ({
  links: { noteSaved: (path: string) => void order.push(`index ${path}`) },
}))
vi.mock('../../platform/src/windows', () => ({
  windows: {
    get alone() {
      return alone
    },
    say: (kind: string, what: { path: string; text: string }) => {
      order.push('said')
      said.push({ kind, ...what })
    },
  },
  oneWriteAt: async (path: string, run: (turn: { write: (work: () => unknown) => unknown }) => Promise<unknown>) => {
    order.push(`turn ${path}`)
    const answer = await run({ write: (work) => work() })
    order.push(`turn over ${path}`)
    return answer
  },
}))
const { writeFile, writeIfAbsent } = await import('./api')
afterEach(() => {
  order.length = 0
  said.length = 0
  alone = false
  there = false
  appears = false
})
describe('a file written', () => {
  test('in its turn, and said within it', async () => {
    await writeFile('/s/a.md', 'words', 'any')
    expect(order).toEqual(['turn /s/a.md', 'look_note', 'write_note', 'said', 'turn over /s/a.md', 'index /s/a.md'])
    expect(said).toEqual([{ kind: 'words', path: '/s/a.md', text: 'words' }])
  })
  test('says nothing to nobody', async () => {
    alone = true
    await writeFile('/s/a.md', 'words', 'any')
    expect(said).toEqual([])
    expect(order).toContain('write_note')
  })
  test('only if absent: the write itself says whether a note is there, and nothing looks before it', async () => {
    expect(await writeIfAbsent('/s/a.md', '')).toBe(true)
    expect(order).toEqual(['turn /s/a.md', 'write_note', 'said', 'turn over /s/a.md', 'index /s/a.md'])
    order.length = 0
    there = true
    expect(await writeIfAbsent('/s/a.md', '')).toBe(false)
    expect(order).toEqual(['turn /s/a.md', 'write_note', 'turn over /s/a.md'])
  })
  test('only if absent: a note that appears between the look and the write is not written over, and was there', async () => {
    appears = true
    expect(await writeIfAbsent('/s/a.md', 'mine')).toBe(false)
    expect(order).not.toContain('index /s/a.md')
  })
})
