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
vi.mock('./ai-entry', () => ({ askedEntry: () => new Promise<Entry>((answer) => (thinks = answer)) }))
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
      provider: { id: 'one', kind: 'openai', name: 'One', model: 'one' },
      onclose: () => undefined,
    },
  })
  flushSync()
}
const field = () => target.querySelector<HTMLInputElement>('input.field')!
const flag = () =>
  target.querySelector<HTMLButtonElement>('button[aria-label="Priority"]')?.style.getPropertyValue('color')
const chips = () => [...target.querySelectorAll<HTMLElement>('[data-chip]')].map((one) => one.textContent)
function type(words: string) {
  const input = field()
  input.value = words
  input.setSelectionRange(words.length, words.length)
  input.dispatchEvent(new Event('input', { bubbles: true }))
  flushSync()
}
function pasted(text: string) {
  const event = new Event('paste', { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'clipboardData', { value: { files: [], getData: () => text } })
  field().dispatchEvent(event)
  flushSync()
  return event.defaultPrevented
}
function press(key: string) {
  field().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
  flushSync()
}
async function pick(name: string, said: string) {
  const controls = [...target.querySelectorAll<HTMLButtonElement>('button.control')]
  controls.find((one) => (one.ariaLabel ?? one.textContent).includes(name))?.click()
  flushSync()
  const row = await vi.waitFor(() => {
    const rows = [...document.querySelectorAll<HTMLElement>('[role^="menuitem"]')]
    const found = rows.find((one) => one.textContent.includes(said))
    if (!found) throw new Error('no row')
    return found
  })
  row.click()
  flushSync()
}
async function add(): Promise<Entry | undefined> {
  target.querySelector<HTMLButtonElement>('button.add')?.click()
  await vi.waitFor(() => expect(handed).toHaveLength(1))
  return handed[0]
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
test('the flag of p1 wears the tone of a high todo', () => {
  const high = priorityTone(3)
  expect(high).toBeTruthy()
  shown('Call mum p1')
  expect(flag()).toBe(high)
})
test('p4 leaves the flag uncoloured', () => {
  shown('Call mum p4')
  expect(flag()).toBe('')
})
test('a line read as a todo lights its chips and adds the todo they say', async () => {
  shown()
  type('Buy milk #home p1 tomorrow {30 nov}')
  expect(chips()).toEqual(['#home', 'p1', 'tomorrow', '{30 nov}'])
  const entry = await add()
  expect(entry).toEqual({
    title: 'Buy milk',
    labels: ['home'],
    priority: 3,
    start: '2026-11-20',
    deadline: '2026-11-30',
  })
})
test('a todo typed with every repeats from its first day', async () => {
  shown()
  type('Water plants every day')
  expect(chips()).toEqual(['every day'])
  const entry = await add()
  expect(entry).toMatchObject({ title: 'Water plants', repeat: 'every day', start: '2026-11-19' })
})
test('a time beside a day is added with it', async () => {
  shown()
  type('Call mum tomorrow 13:00 by 30 nov 18:00')
  expect(chips()).toEqual(['tomorrow 13:00', 'by 30 nov 18:00'])
  expect(await add()).toMatchObject({
    start: '2026-11-20',
    startTime: '13:00',
    deadline: '2026-11-30',
    deadlineTime: '18:00',
  })
})
test('a time with no day beside it stays in the title', async () => {
  shown()
  type('call at 4pm')
  expect(chips()).toEqual([])
  expect((await add())?.title).toBe('call at 4pm')
})
test('a chip turned back into words by Backspace is added as words', async () => {
  shown()
  type('Call mum tomorrow')
  expect(chips()).toEqual(['tomorrow'])
  press('Backspace')
  expect(chips()).toEqual([])
  const entry = await add()
  expect(entry?.title).toBe('Call mum tomorrow')
  expect(entry?.start).toBeUndefined()
})
test('a day or priority typed after one was picked is the one the todo gets', async () => {
  shown('Call mum')
  await pick('Priority', 'Priority 3')
  await pick('Start date', 'Today')
  type('Call mum tomorrow p1')
  expect(chips()).toEqual(['tomorrow', 'p1'])
  expect(await add()).toMatchObject({ title: 'Call mum', start: '2026-11-20', priority: 3 })
})
test('a time typed in a repeat after a day was picked is kept with that day', async () => {
  shown('Gym')
  await pick('Start date', 'Tomorrow')
  type('Gym every monday at 17:00')
  expect(await add()).toMatchObject({ start: '2026-11-20', startTime: '17:00', repeat: 'every week on Monday' })
})
test('a pick takes every word against it out of the line', async () => {
  shown('Lunch p1 today with Ann monday p2')
  await pick('Priority', 'Priority 3')
  await pick('Mon', 'Tomorrow')
  expect(field().value).toBe('Lunch with Ann')
  expect(await add()).toMatchObject({ title: 'Lunch with Ann', start: '2026-11-20', priority: 1 })
})
test('a pick leaves the words turned back by Backspace as words', async () => {
  shown()
  type('Ship p1 Black friday')
  press('Backspace')
  type('Ship p1 Black friday offers p2')
  await pick('Priority', 'Priority 3')
  const entry = await add()
  expect(entry).toMatchObject({ title: 'Ship Black friday offers', priority: 1 })
  expect(entry?.start).toBeUndefined()
})
test('No date takes a repeat with its time along, and a later repeat has its own day', async () => {
  shown('Gym every monday at 17:00')
  await pick('Mon', 'No date')
  expect(field().value).toBe('Gym')
  type('Gym every friday at 18:00')
  expect(await add()).toMatchObject({ start: '2026-11-20', startTime: '18:00', repeat: 'every week on Friday' })
})
test('a label typed twice and taken out in the menu leaves the other words', async () => {
  shown('Buy #home milk #home and bread')
  await pick('Labels', '#home')
  expect(field().value).toBe('Buy milk and bread')
  expect((await add())?.labels).toEqual([])
})
test('a label offered after # is taken with Enter, which adds nothing yet', async () => {
  shown()
  type('Buy bread #ho')
  const offered = [...target.querySelectorAll<HTMLElement>('[role="option"]')].map((one) => one.textContent.trim())
  expect(offered).toEqual(['#home', '#house'])
  press('Enter')
  expect(handed).toEqual([])
  expect(field().value).toBe('Buy bread #home ')
  expect((await add())?.labels).toEqual(['home'])
})
const titles = () => handed.map((one) => one.title)
function slowly() {
  const answers: ((ok: boolean) => void)[] = []
  keeps = () => new Promise<boolean>((done) => answers.push(done))
  return async (ok: boolean) => {
    answers.shift()?.(ok)
    await new Promise((done) => setTimeout(done, 0))
    flushSync()
  }
}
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
  for (let kept = 0; kept < 2; kept++) await answer(true)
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
function click(name: string) {
  ;[...target.querySelectorAll('button')].find((one) => (one.title || one.textContent) === name)?.click()
  flushSync()
}
function eachLine(lines: string) {
  pasted(lines)
  click('One per line')
}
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
test('marks alone in the field go to every pasted line', async () => {
  shown()
  type('p1 ')
  eachLine('One\nTwo')
  await vi.waitFor(() => expect(handed).toHaveLength(2))
  expect(handed.map((one) => one.priority)).toEqual([3, 3])
  await vi.waitFor(() => expect(field().value).toBe(''))
})
test('pasted lines get nothing from a todo typed in the field, which keeps its day and picks', async () => {
  shown()
  type('Call mum tomorrow')
  await pick('Priority', 'Priority 1')
  eachLine('Milk\nEggs today')
  await vi.waitFor(() => expect(handed).toHaveLength(2))
  expect(handed).toMatchObject([{ title: 'Milk' }, { title: 'Eggs', start: '2026-11-19' }])
  expect(handed[0]).not.toHaveProperty('start')
  expect(handed.map((one) => one.priority)).toEqual([undefined, undefined])
  press('Enter')
  expect(handed[2]).toMatchObject({ title: 'Call mum', start: '2026-11-20', priority: 3 })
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
test('one task adds the pasted lines to what is typed', () => {
  shown('Buy')
  pasted('Milk\nEggs')
  click('One task')
  expect(field().value).toBe('Buy Milk Eggs')
})
test('the field is done only when nothing is left in it or on its way', async () => {
  const answer = slowly()
  const open = () => {
    field().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true }))
    flushSync()
  }
  const described = (words: string) => {
    const place = target.querySelector<HTMLTextAreaElement>('textarea.words')
    if (!place) throw new Error('no description')
    place.value = words
    place.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
  }
  shown()
  press('Enter')
  await answer(true)
  type('Buy milk')
  press('Enter')
  type('Buy milk Call Ann')
  await answer(true)
  expect(done).toEqual([])
  open()
  press('ArrowDown')
  described('ask about Sunday')
  await answer(true)
  expect(done).toEqual([])
  described('')
  eachLine('Milk\nEggs')
  type('Call mum')
  open()
  await answer(true)
  await answer(true)
  expect(field().value).toBe('')
  expect(done).toEqual([])
  await answer(false)
  expect(target.querySelector('.pasted')).not.toBeNull()
  expect(done).toEqual([])
  click('One per line')
  await answer(true)
  expect(done).toEqual([true])
})
test('a very long paste goes to the description, and one of many lines offers a task a line', () => {
  const long = 'The heron stands still in the shallows. '.repeat(3_000)
  const description = () => target.querySelector<HTMLTextAreaElement>('textarea.words')
  shown()
  expect(pasted(`${long}\none more`)).toBe(true)
  expect(description()).toBeNull()
  expect(target.querySelector('.pasted')).not.toBeNull()
  expect(pasted(long)).toBe(true)
  expect(field().value).toBe('')
  expect(description()?.value).toBe(long)
  pasted(long)
  expect(description()?.value).toBe(`${long}\n\n${long}`)
  expect(pasted('Call mum tomorrow')).toBe(false)
})
test.each([
  ['Start date', 'true'],
  ['Deadline', null],
])('%s picks from a calendar whose passed days say disabled: %s', async (name, disabled) => {
  shown('Call Ann')
  await pick(name, 'Pick a date')
  const passed = await vi.waitFor(() => {
    const found = document.querySelector('[data-day="2026-11-18"]')
    if (!found) throw new Error('no calendar')
    return found
  })
  expect(passed.getAttribute('aria-disabled')).toBe(disabled)
})
