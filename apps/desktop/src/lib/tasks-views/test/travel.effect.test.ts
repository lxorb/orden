import 'fake-indexeddb/auto'
import { providePort } from '@orden/contracts'
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { addTask, dayAfter, dayOf, todos } from '../../tasks-model/src/api'
import BoardTab from './BoardTab.svelte'

providePort('sync.account', {
  token: null,
  user: null,
  spaces: [],
  signedIn: false,
  loadSpaces: async () => undefined,
  recheck: async () => undefined,
  signedOutBy: () => false,
  forgetWithSession: () => undefined,
  askBeforeLeaving: () => undefined,
})
const NOW = new Date(2026, 11, 7, 12)
const TODAY = dayOf(NOW)
const DAY = dayAfter(TODAY, 3)
let close: (() => void) | undefined
beforeAll(async () => {
  const made = await addTask('Warm up', { typed: false })
  if (made) await todos.remove(made.id)
})
beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] })
})
afterEach(async () => {
  close?.()
  close = undefined
  document.body.replaceChildren()
  await Promise.all(todos.todos.map((one) => todos.remove(one.id)))
  vi.useRealTimers()
})
function board() {
  const target = document.createElement('div')
  document.body.append(target)
  const view = mount(BoardTab, { target }) as { show: (next: boolean) => boolean }
  close = () => void unmount(view)
  flushSync()
  const click = (at: string) => {
    document.querySelector<HTMLElement>(at)?.click()
    flushSync()
  }
  return {
    target,
    click,
    show: (next: boolean) => {
      view.show(next)
      flushSync()
    },
    travel: () => {
      click('[data-todos-travel] [aria-haspopup="dialog"]')
      click(`[data-day="${DAY}"]`)
    },
    titles: () => [...target.querySelectorAll('[data-todo] .title')].map((one) => one.textContent.trim()),
    chip: () => target.querySelector('[data-todos-travel] .orden-chip')?.textContent.replace(/\s+/g, ' ').trim(),
  }
}
async function made(title: string, patch: Parameters<typeof todos.update>[1]) {
  const one = await addTask(title, { typed: false })
  await todos.update(one?.id ?? '', patch)
  return one?.id ?? ''
}
describe('Travel in time on the board', () => {
  test('shows the day picked and what has started by then, and one press goes back to today', async () => {
    await made('Now', {})
    await made('Then', { start: DAY })
    await made('After', { start: dayAfter(DAY, 1) })
    const { travel, titles, chip, click } = board()
    expect([titles(), chip()]).toEqual([['Now'], 'Travel in time'])
    travel()
    expect([titles(), chip()]).toEqual([['Now', 'Then'], 'Travel in time Thursday'])
    click('[data-todos-back-to-today]')
    expect(chip()).toBe('Travel in time')
    await vi.waitFor(() => expect(titles()).toEqual(['Now']))
  })
  test('is only a view: a todo done there is done now, and one that repeats goes on from the real today', async () => {
    const once = await made('Once', { start: DAY })
    const often = await made('Often', { repeat: 'every! 2 days', start: DAY })
    const { target, travel } = board()
    travel()
    for (const id of [once, often]) target.querySelector<HTMLInputElement>(`[data-todo="${id}"] .tick`)?.click()
    await vi.waitFor(() => expect(todos.todo(once)?.done).toBe(true))
    await vi.waitFor(() => expect(todos.todo(often)?.start).toBe(dayAfter(TODAY, 2)))
    const done = todos.todos.filter((one) => one.done)
    expect(done.map((one) => [one.title, dayOf(one.doneAt ?? 0)]).sort()).toEqual([
      ['Often', TODAY],
      ['Once', TODAY],
    ])
  })
  test('reads a day typed there from the day shown, as its rows and columns name it', async () => {
    const { target, travel } = board()
    travel()
    const field = target.querySelector<HTMLInputElement>('[data-todos-add]')
    if (!field) throw new Error('no field')
    field.value = 'Pack {tomorrow}'
    field.setSelectionRange(field.value.length, field.value.length)
    field.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
    field.closest('form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    await vi.waitFor(() => expect(todos.todos[0]?.deadline).toBe(dayAfter(DAY, 1)))
    flushSync()
    expect(target.querySelector('[data-deadline]')?.textContent.trim()).toBe('Tomorrow')
  })
  test('is over once another tab is in front, and when the board is opened again', () => {
    const { travel, chip, show } = board()
    travel()
    show(false)
    show(true)
    expect(chip()).toBe('Travel in time')
    travel()
    close?.()
    expect(board().chip()).toBe('Travel in time')
  })
})
