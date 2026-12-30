import 'fake-indexeddb/auto'
import { beforeEach, expect, test, vi } from 'vitest'
import { providePort } from '@orden/contracts'
import { owed } from '../../held-database/src/api'

const started = vi.hoisted(() => [] as string[])
const carried = vi.hoisted(() => [] as unknown[])
const sent = vi.hoisted(() => [] as string[])
const refusal = vi.hoisted(() => ({ now: {} }))
const back = vi.hoisted(() => [] as unknown[])
const made = vi.hoisted(() => ({ id: 't', turns: [] }))
vi.mock('../../ai-providers/src/api', () => ({
  ai: { providerFor: () => ({ id: 'one' }) },
}))
vi.mock('./store/chat.svelte', () => ({
  chat: {
    backInField: (words: unknown) => void back.push(words),
    sendIn: (_thread: unknown, question: string) => {
      sent.push(question)
      return Promise.resolve({ stop: 'end', turn: null })
    },
    startHere: (question: string, chips: unknown[]) => {
      started.push(question)
      carried.push(chips)
      return {
        thread: made,
        ended: Promise.resolve({ stop: 'end', turn: null, ...refusal.now }),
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
  quick.now.question = 'Why do herons stand on one leg?'
  const asking = quick.ask()
  quick.close()
  await asking
  expect(started).toEqual(['Why do herons stand on one leg?'])
  expect(quick.turns).toEqual([])
})
test('a second Enter while the first question is still loading starts no second chat', async () => {
  quick.show()
  quick.now.question = 'One'
  const first = quick.ask()
  quick.now.question = 'Two'
  await quick.ask()
  await first
  expect(started).toEqual(['One'])
  expect(quick.now.question).toBe('Two')
  quick.close()
})
test('a question that could not be sent stands in the field again, and is asked as a new one', async () => {
  quick.show()
  quick.now.question = 'Why do herons stand on one leg?'
  quick.take('Birds', 'They rest.')
  refusal.now = { stop: 'error', error: 'That key was refused.' }
  await quick.ask()
  refusal.now = {}
  expect([quick.now.question, quick.now.texts.length, quick.trouble]).toEqual([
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
  quick.now.question = 'Why do herons stand on one leg?'
  await expect(quick.ask()).rejects.toThrow('dropped')
  expect(quick.now.question).toBe('Why do herons stand on one leg?')
  providePort('shell.part', (load) => load())
  await quick.ask()
  expect(started).toEqual(['Why do herons stand on one leg?'])
  quick.close()
})
test('a question whose sheet is closed before it is refused goes to the panel’s field', async () => {
  quick.show()
  quick.now.question = 'Why do herons stand on one leg?'
  quick.take('Birds', 'They rest.')
  refusal.now = { stop: 'error', error: 'That key was refused.' }
  const asking = quick.ask()
  quick.close()
  await asking
  refusal.now = {}
  expect(back).toMatchObject([{ text: 'Why do herons stand on one leg?', chips: [{ text: 'They rest.' }] }])
  expect(quick.now.question).toBe('')
})
test('a side chat carries the chat it was opened from, hides without ending, and goes on where it was', async () => {
  const main = { id: 'm', title: 'Herons', space: 'work', turns: [{}] }
  side.aside(main as never)
  side.now.question = 'And egrets?'
  await side.ask()
  expect(started).toEqual(['And egrets?'])
  expect(carried).toEqual([[{ kind: 'thread', id: 'm', label: 'Herons', space: 'work' }]])
  side.close()
  expect(side.open).toBe(false)
  expect(side.of).toBe('m')
  side.aside(main as never)
  side.now.question = 'Where do they nest?'
  await side.ask()
  expect(started).toEqual(['And egrets?'])
  expect(sent).toEqual(['Where do they nest?'])
  side.end()
  expect(side.of).toBeNull()
  side.aside({ ...main, id: 'n', turns: [] } as never)
  expect(side.now.context).toBeNull()
  side.now.question = 'Fresh'
  await side.ask()
  expect(started).toEqual(['And egrets?', 'Fresh'])
  side.end()
})
test('what was not sent in a side chat stays with its chat when it is closed, and a question asked beside it leaves it there (lxorb/orden-issues#3404)', async () => {
  const main = { id: 'k', title: '', space: 'work', turns: [] }
  const unsent = () => [side.now.question, side.now.texts.map((one) => one.label)]
  side.aside(main as never)
  side.now.question = 'Half a thought'
  side.take('Birds', 'They rest.')
  side.end()
  expect([side.open, side.of]).toEqual([false, null])
  side.aside(main as never)
  expect(unsent()).toEqual(['Half a thought', ['Birds']])
  const asked = side.askBeside('And egrets?')
  expect(unsent()).toEqual(['Half a thought', ['Birds']])
  await side.askBeside('And storks?')
  await asked
  expect([started, carried]).toEqual([['And egrets?'], [[]]])
  expect(unsent()).toEqual(['And storks?\n\nHalf a thought', ['Birds']])
  side.aside({ ...main, id: 'l' } as never)
  expect(unsent()).toEqual(['', []])
  quick.show()
  quick.take('Birds', 'They rest.')
  quick.close()
  quick.show()
  expect(quick.now.texts).toEqual([])
  quick.close()
})
test('a question typed and not asked is there again after the app ended, until the sheet is closed (lxorb/orden-issues#3048)', async () => {
  const again = async () => {
    vi.resetModules()
    const now = await import('./quick.svelte')
    now.quick.show()
    now.side.aside({ id: 'm', title: 'Herons', space: 'work', turns: [] } as never)
    return now
  }
  const kept = (text: string) =>
    vi.waitFor(async () =>
      expect((await owed<{ text: string }>('draft').of('nobody')).map((one) => one.value.text)).toContain(text),
    )
  const first = await again()
  first.quick.now.question = 'Why do herons'
  first.side.now.question = 'And egrets'
  await kept('And egrets')
  const second = await again()
  await vi.waitFor(() =>
    expect([second.quick.now.question, second.side.now.question]).toEqual(['Why do herons', 'And egrets']),
  )
  second.quick.close()
  second.side.aside({ id: 'n', title: '', space: 'work', turns: [] } as never)
  expect(second.side.now.question).toBe('')
  second.side.now.question = 'last'
  await kept('last')
  const third = await again()
  third.side.aside({ id: 'n', title: '', space: 'work', turns: [] } as never)
  await vi.waitFor(() => expect(third.side.now.question).toBe('last'))
  expect(third.quick.now.question).toBe('')
})
