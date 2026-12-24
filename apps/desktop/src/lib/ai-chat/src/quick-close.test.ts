import { beforeEach, expect, test, vi } from 'vitest'
import { providePort } from '@orden/contracts'

const started = vi.hoisted(() => [] as string[])
const carried = vi.hoisted(() => [] as unknown[])
const sent = vi.hoisted(() => [] as string[])
const refusal = vi.hoisted(() => ({ now: {} }))
const back = vi.hoisted(() => [] as unknown[])
vi.mock('../../panes/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../panes/src/api')>()),
  views: { of: () => null },
}))
vi.mock('../../ai-providers/src/api', async (original) => ({
  ...(await original<typeof import('../../ai-providers/src/api')>()),
  ai: { providerFor: () => ({ id: 'one' }) },
}))
vi.mock('./store/around', () => ({
  noteInFront: () => null,
  selectionHere: () => ({ text: '', picked: null }),
  SELECTION_CHIP: {},
}))
vi.mock('./store/chat.svelte', () => ({
  chat: {
    running: [],
    pending: {},
    watched: {},
    watch: () => undefined,
    unwatch: () => undefined,
    saw: () => Promise.resolve(),
    backInField: (words: unknown) => void back.push(words),
    sendIn: (_thread: unknown, question: string) => {
      sent.push(question)
      return Promise.resolve({ stop: 'end', turn: null, usage: null })
    },
    startHere: (question: string, chips: unknown[]) => {
      started.push(question)
      carried.push(chips)
      return {
        thread: { id: 't', turns: [] },
        ended: Promise.resolve({ stop: 'end', turn: null, usage: null, ...refusal.now }),
      }
    },
  },
}))
const { quick, side } = await import('./quick.svelte')
beforeEach(() => {
  started.length = 0
  carried.length = 0
  sent.length = 0
  quick.end()
  side.end()
})
test('a question sent just before the quick question closes is still asked', async () => {
  quick.show()
  quick.question = 'Why do herons stand on one leg?'
  const asking = quick.ask()
  quick.close()
  await asking
  expect(started).toEqual(['Why do herons stand on one leg?'])
  expect(quick.turns).toEqual([])
})
test('a second Enter while the first question is still loading starts no second chat', async () => {
  quick.show()
  quick.question = 'One'
  const first = quick.ask()
  quick.question = 'Two'
  await quick.ask()
  await first
  expect(started).toEqual(['One'])
  expect(quick.question).toBe('Two')
  quick.close()
})
test('a question that could not be sent stands in the field again, and is asked as a new one', async () => {
  quick.show()
  quick.question = 'Why do herons stand on one leg?'
  quick.take('Birds', 'They rest.')
  refusal.now = { stop: 'error', error: 'That key was refused.' }
  await quick.ask()
  refusal.now = {}
  expect([quick.question, quick.texts.length, quick.trouble]).toEqual([
    'Why do herons stand on one leg?',
    1,
    'That key was refused.',
  ])
  await quick.ask()
  expect(started).toHaveLength(2)
  expect(carried[1]).toHaveLength(1)
  quick.close()
})
test('a question whose chat did not arrive stands in the field again', async () => {
  providePort('shell.part', () => Promise.reject(new DOMException('dropped', 'AbortError')))
  quick.show()
  quick.question = 'Why do herons stand on one leg?'
  await expect(quick.ask()).rejects.toThrow('dropped')
  expect(quick.question).toBe('Why do herons stand on one leg?')
  providePort('shell.part', (load) => load())
  await quick.ask()
  expect(started).toEqual(['Why do herons stand on one leg?'])
  quick.close()
})
test('a question whose sheet is closed before it is refused goes to the panel’s field', async () => {
  quick.show()
  quick.question = 'Why do herons stand on one leg?'
  quick.take('Birds', 'They rest.')
  refusal.now = { stop: 'error', error: 'That key was refused.' }
  const asking = quick.ask()
  quick.close()
  await asking
  refusal.now = {}
  expect(back).toMatchObject([{ text: 'Why do herons stand on one leg?', chips: [{ text: 'They rest.' }] }])
  expect(quick.question).toBe('')
})
test('a side chat carries the chat it was opened from, hides without ending, and goes on where it was', async () => {
  const main = { id: 'm', title: 'Herons', space: 'work', turns: [{}] }
  side.aside(main as never)
  side.question = 'And egrets?'
  await side.ask()
  expect(started).toEqual(['And egrets?'])
  expect(carried).toEqual([[{ kind: 'thread', id: 'm', label: 'Herons', space: 'work' }]])
  side.close()
  expect(side.open).toBe(false)
  expect(side.of).toBe('m')
  side.aside(main as never)
  side.question = 'Where do they nest?'
  await side.ask()
  expect(started).toEqual(['And egrets?'])
  expect(sent).toEqual(['Where do they nest?'])
  side.end()
  expect(side.of).toBeNull()
  side.aside({ ...main, id: 'n', turns: [] } as never)
  expect(side.context).toBeNull()
  side.question = 'Fresh'
  await side.ask()
  expect(started).toEqual(['And egrets?', 'Fresh'])
  side.end()
})
