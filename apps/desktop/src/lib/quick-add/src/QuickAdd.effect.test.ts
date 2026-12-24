import { providePort } from '@orden/contracts'
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { priorityTone } from '../../tasks-model/src/api'
import type { Entry } from './entry'

const QuickAdd = (await import('./QuickAdd.svelte')).default
let target: HTMLDivElement
let drawn: ReturnType<typeof mount> | undefined
let handed: Entry[] = []
let done: boolean[] = []
let keeps: () => Promise<boolean> = () => Promise.resolve(true)
let thinks: (entry: Entry) => void = () => undefined
let thinksNot: (error: Error) => void = () => undefined
function shown(text = '') {
  target = document.createElement('div')
  document.body.append(target)
  drawn = mount(QuickAdd, {
    target,
    props: {
      langs: ['en'],
      tags: ['home', 'house', 'work'],
      prefill: { text },
      dictates: false,
      onsubmit: (entry: Entry) => {
        handed.push(entry)
        return keeps()
      },
      ondone: (open: boolean) => done.push(open),
      think: () => new Promise<Entry>((answer, refuse) => ([thinks, thinksNot] = [answer, refuse])),
      onclose: () => undefined,
    },
  })
  flushSync()
}
const field = () => target.querySelector<HTMLInputElement>('input.field')!
const description = () => target.querySelector<HTMLTextAreaElement>('textarea.words')
const chips = () => [...target.querySelectorAll<HTMLElement>('[data-chip]')].map((one) => one.textContent)
const titles = () => handed.map((one) => one.title)
function type(words: string, into: HTMLInputElement | HTMLTextAreaElement | null = field()) {
  if (!into) throw new Error('no field')
  into.value = words
  into.setSelectionRange(words.length, words.length)
  into.dispatchEvent(new Event('input', { bubbles: true }))
  flushSync()
}
function pasted(text: string) {
  const event = new Event('paste', { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'clipboardData', { value: { files: [], getData: () => text } })
  field().dispatchEvent(event)
  flushSync()
  return event.defaultPrevented
}
function press(key: string, ctrlKey = false) {
  field().dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey, bubbles: true, cancelable: true }))
  flushSync()
}
const button = (name: string) =>
  [...target.querySelectorAll('button')].find((one) =>
    [one.title, one.ariaLabel, one.textContent].find(Boolean)?.includes(name),
  )
function click(name: string) {
  button(name)?.click()
  flushSync()
}
function eachLine(lines: string) {
  pasted(lines)
  click('One per line')
}
async function pick(name: string, said: string) {
  click(name)
  const row = await vi.waitFor(() => {
    const rows = [...document.querySelectorAll<HTMLElement>('[role^="menuitem"]')]
    const found = rows.find((one) => one.textContent.includes(said))
    if (!found) throw new Error('no row')
    return found
  })
  row.click()
  flushSync()
}
function slowly() {
  const answers: ((ok: boolean) => void)[] = []
  keeps = () => new Promise<boolean>((done) => answers.push(done))
  return async (ok: boolean) => {
    answers.shift()?.(ok)
    await new Promise((done) => setTimeout(done, 0))
    flushSync()
  }
}
beforeEach(() => {
  vi.useFakeTimers({ now: new Date(2026, 10, 19, 10, 0), toFake: ['Date'] })
  handed = []
  done = []
  keeps = () => Promise.resolve(true)
})
afterEach(() => {
  vi.useRealTimers()
  if (drawn) void unmount(drawn)
  target.remove()
})
test('a line read as a todo lights its chips and its flag, and adds the todo they say', () => {
  shown('Call mum p4')
  expect(button('Priority')?.style.color).toBe('')
  type('Buy milk #home p1 tomorrow {30 nov}')
  expect(chips()).toEqual(['#home', 'p1', 'tomorrow', '{30 nov}'])
  expect(button('Priority')?.style.getPropertyValue('color')).toBe(priorityTone(3))
  press('Enter')
  const days = { start: '2026-11-20', deadline: '2026-11-30' }
  expect(handed).toEqual([{ title: 'Buy milk', labels: ['home'], priority: 3, ...days }])
})
test.each<[string, string, [string, string][], string | null, Partial<Entry>]>([
  [
    'what is typed after a pick is what counts',
    'Call mum',
    [
      ['Priority', 'Priority 3'],
      ['Start date', 'Today'],
    ],
    'Call mum tomorrow p1',
    { title: 'Call mum', start: '2026-11-20', priority: 3 },
  ],
  [
    'a time typed in a repeat is kept with the day picked before',
    'Gym',
    [['Start date', 'Tomorrow']],
    'Gym every monday at 17:00',
    { start: '2026-11-20', startTime: '17:00', repeat: 'every week on Monday' },
  ],
  [
    'every word against a pick leaves the line',
    'Lunch p1 today with Ann monday p2',
    [
      ['Priority', 'Priority 3'],
      ['Mon', 'Tomorrow'],
    ],
    null,
    { title: 'Lunch with Ann', start: '2026-11-20', priority: 1 },
  ],
  [
    'No date takes a repeat with its time along, and a later repeat has its own day',
    'Gym every monday at 17:00',
    [['Mon', 'No date']],
    'Gym every friday at 18:00',
    { title: 'Gym', start: '2026-11-20', startTime: '18:00', repeat: 'every week on Friday' },
  ],
  [
    'a label typed twice and taken out in the menu leaves the other words',
    'Buy #home milk #home and bread',
    [['Labels', '#home']],
    null,
    { title: 'Buy milk and bread', labels: [] },
  ],
])('%s', async (_, first, picks, then, want) => {
  shown(first)
  for (const [name, said] of picks) await pick(name, said)
  if (then) type(then)
  press('Enter')
  expect(handed).toMatchObject([want])
})
test('a pick leaves the words turned back by Backspace as words', async () => {
  shown()
  type('Ship p1 Black friday')
  press('Backspace')
  type('Ship p1 Black friday offers p2')
  await pick('Priority', 'Priority 3')
  press('Enter')
  expect(handed).toEqual([{ title: 'Ship Black friday offers', labels: [], priority: 1 }])
})
test('a label offered after # is taken with Enter, which adds nothing yet', () => {
  shown()
  type('Buy bread #ho')
  const offered = [...target.querySelectorAll<HTMLElement>('[role="option"]')].map((one) => one.textContent.trim())
  expect(offered).toEqual(['#home', '#house'])
  press('Enter')
  expect(handed).toEqual([])
  expect(field().value).toBe('Buy bread #home ')
})
test('words typed while the todo before is being kept are a todo of their own', async () => {
  const answer = slowly()
  shown()
  type('Buy milk p1')
  press('Enter')
  press('Enter')
  type('Buy milk p1Call Ann')
  press('Enter')
  type('Buy milk p1Call Ann and Bo')
  await answer(true)
  expect(titles()).toEqual(['Buy milk', 'Call Ann'])
  expect(handed[1]?.priority).toBeUndefined()
  expect(field().value).toBe('Call Ann and Bo')
  await answer(true)
  expect(field().value).toBe(' and Bo')
  expect(handed).toHaveLength(2)
})
test('each Enter is one todo, however many are waiting for the one before', async () => {
  const answer = slowly()
  shown()
  for (const words of ['One', 'OneTwo', 'OneTwoThree']) {
    type(words)
    press('Enter')
  }
  for (let kept = 0; kept < 3; kept++) await answer(true)
  expect(titles()).toEqual(['One', 'Two', 'Three'])
  expect(field().value).toBe('')
})
test('a todo changed while it waits is added as it reads now, once', async () => {
  const answer = slowly()
  shown()
  for (const words of ['Milk', 'MilkBred', 'MilkBread']) {
    type(words)
    press('Enter')
  }
  for (let kept = 0; kept < 2; kept++) await answer(true)
  expect(titles()).toEqual(['Milk', 'Bread'])
  expect(field().value).toBe('')
})
test('a todo that was not kept stays typed, and nothing typed after it is added with it', async () => {
  const answer = slowly()
  shown()
  type('Buy milk')
  await pick('Priority', 'Priority 1')
  press('Enter')
  type('Buy milk and bread')
  press('Enter')
  await answer(false)
  expect(titles()).toEqual(['Buy milk'])
  expect(field().value).toBe('Buy milk and bread')
  press('Enter')
  expect(handed[1]).toMatchObject({ title: 'Buy milk and bread', priority: 3 })
})
test('a chip given back as words stays so in its own todo and in no other', async () => {
  const answer = slowly()
  shown()
  type('Read p1')
  press('Backspace')
  press('Enter')
  type('Read p1Read p1 tomorrow')
  press('Backspace')
  press('Enter')
  await answer(true)
  expect(titles()).toEqual(['Read p1', 'Read tomorrow'])
  type('Read p1 tomorrowp1 Read p1')
  press('Backspace')
  press('Enter')
  await answer(true)
  expect(handed[2]).toMatchObject({ title: 'Read p1', priority: 3 })
})
test('what was picked for one todo is not picked for the next, and marks alone are no todo', async () => {
  const answer = slowly()
  shown('Buy milk')
  await pick('Priority', 'Priority 1')
  press('Enter')
  await pick('Start date', 'Tomorrow')
  type('Buy milkCall Ann')
  press('Enter')
  await answer(true)
  expect(handed[1]).toEqual({ title: 'Call Ann', labels: [], start: '2026-11-20' })
  type('Call Ann #home')
  press('Enter')
  await answer(true)
  expect(field().value).toBe(' #home')
  expect(handed).toHaveLength(2)
})
test('one per line leaves every word in the field, before and after a refusal', async () => {
  const answer = slowly()
  shown()
  type('Buy milk')
  press('Enter')
  eachLine('One\nTwo')
  expect(titles()).toEqual(['Buy milk', 'One'])
  await answer(false)
  await answer(false)
  expect(field().value).toBe('Buy milk')
  type('Buy milk and Call Ann')
  click('One per line')
  await answer(true)
  await answer(true)
  expect(titles()).toEqual(['Buy milk', 'One', 'One', 'Two'])
  expect(field().value).toBe('Buy milk and Call Ann')
})
test('pasted lines get the marks that stand alone in the field, and nothing from a todo typed there', async () => {
  shown()
  type('p1 ')
  eachLine('One\nTwo')
  await vi.waitFor(() => expect(handed).toMatchObject([{ priority: 3 }, { priority: 3 }]))
  await vi.waitFor(() => expect(field().value).toBe(''))
  handed = []
  type('Call mum tomorrow')
  await pick('Priority', 'Priority 1')
  eachLine('Milk\nEggs today')
  const each = [
    { title: 'Milk', labels: [] },
    { title: 'Eggs', labels: [], start: '2026-11-19' },
  ]
  await vi.waitFor(() => expect(handed).toEqual(each))
  press('Enter')
  expect(handed[2]).toMatchObject({ title: 'Call mum', start: '2026-11-20', priority: 3 })
})
test('a task the AI did not answer for is added as it was typed, and that is said', async () => {
  const say = vi.fn()
  providePort('shell.notice', { say })
  shown('Call mum')
  click('Add with AI')
  await vi.waitFor(() => {
    thinksNot(new Error('The model did not answer.'))
    expect(titles()).toEqual(['Call mum'])
  })
  expect(say).toHaveBeenCalledWith('The model did not answer.')
})
test('lines pasted while AI thinks or while others are being added are all still there', async () => {
  shown()
  type('Call mum')
  click('Add with AI')
  pasted('Milk\nEggs')
  await vi.waitFor(() => {
    thinks({ title: 'Call mum', labels: [] })
    expect(field().value).toBe('')
  })
  expect(done).toEqual([])
  const answer = slowly()
  click('One per line')
  pasted('Tea\nJam')
  await answer(false)
  click('One per line')
  for (let left = 4; left > 0; left--) await answer(true)
  expect(titles()).toEqual(['Call mum', 'Milk', 'Milk', 'Eggs', 'Tea', 'Jam'])
  expect(done).toEqual([false])
})
test('the field is done only when nothing is left in it or on its way', async () => {
  const answer = slowly()
  shown()
  press('Enter')
  await answer(true)
  type('Buy milk')
  press('Enter')
  type('Buy milk Call Ann')
  await answer(true)
  expect(done).toEqual([])
  press('Enter', true)
  press('ArrowDown')
  type('ask about Sunday', description())
  await answer(true)
  expect(done).toEqual([])
  type('', description())
  eachLine('Milk\nEggs')
  type('Call mum')
  press('Enter', true)
  await answer(true)
  await answer(true)
  expect(field().value).toBe('')
  expect(done).toEqual([])
  await answer(false)
  expect(done).toEqual([])
  click('One per line')
  await answer(true)
  expect(done).toEqual([true])
})
test('many pasted lines are offered as one task or one a line, and one very long one is the description', () => {
  const long = 'The heron stands still in the shallows. '.repeat(3_000)
  shown('Buy')
  expect(pasted('Milk\nEggs')).toBe(true)
  click('One task')
  expect(field().value).toBe('Buy Milk Eggs')
  expect(pasted(`${long}\none more`)).toBe(true)
  expect(description()).toBeNull()
  click('Cancel')
  for (const all of [long, `${long}\n\n${long}`]) {
    expect(pasted(long)).toBe(true)
    expect(description()?.value).toBe(all)
  }
  expect(field().value).toBe('Buy Milk Eggs')
  expect(pasted('Call mum tomorrow')).toBe(false)
})
test.each([
  ['Start date', 'true'],
  ['Deadline', null],
])(
  '%s picks from a calendar whose passed days say disabled: %s, and nothing covers the page',
  async (name, disabled) => {
    shown('Call Ann')
    await pick(name, 'Pick a date')
    const passed = await vi.waitFor(() => {
      const found = document.querySelector('[data-day="2026-11-18"]')
      if (!found) throw new Error('no calendar')
      return found
    })
    expect(passed.getAttribute('aria-disabled')).toBe(disabled)
    expect(document.querySelector('.orden-scrim:not(.is-clear), [data-covers]')).toBeNull()
  },
)
