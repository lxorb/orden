import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { overlays } from '../../ui-kit/src/api'
import { DateField } from '../src/api'
import { elapse } from '../../../../test/effects/settle'

let shown: ReturnType<typeof mount> | undefined
let told: [string, string][] = []
beforeEach(() => {
  vi.useFakeTimers({ now: new Date(2026, 11, 7, 12), toFake: ['Date'] })
  told = []
})
afterEach(() => {
  if (shown) void unmount(shown)
  shown = undefined
  vi.useRealTimers()
  document.body.replaceChildren()
})
const opener = () => document.querySelector<HTMLButtonElement>('[aria-label="Choose a date"]')!
const isOpen = () => opener().getAttribute('aria-expanded') === 'true'
const day = (iso: string) => document.querySelector<HTMLButtonElement>(`[data-day="${iso}"]`)!
const field = () => document.querySelector<HTMLInputElement>('input[aria-label=Deadline]')!
const chip = (words: string) =>
  [...document.querySelectorAll<HTMLButtonElement>('.foot .orden-chip')].find((one) => one.textContent === words)
function opened(props: { value: string; time?: string }) {
  shown = mount(DateField, {
    target: document.body,
    props: { label: 'Deadline', ...props, onchange: (iso: string, at: string) => told.push([iso, at]) },
  })
  flushSync()
  opener().click()
  flushSync()
}
function press(key: string, on: Element = document.activeElement!) {
  on.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
  flushSync()
}
function typeTime(words: string, key?: string) {
  const time = document.querySelector<HTMLInputElement>('input[aria-label=Time]')!
  time.value = words
  if (key) press(key, time)
  else time.dispatchEvent(new Event('change', { bubbles: true }))
  flushSync()
}
function click(button: HTMLButtonElement | undefined) {
  button?.click()
  flushSync()
}

test('a day picked where a time can follow leaves the picker open, and the time then goes with that day', () => {
  opened({ value: '', time: '' })
  click(day('2026-12-08'))
  expect(isOpen()).toBe(true)
  expect(field().value).not.toBe('')
  typeTime('13:00', 'Enter')
  expect(told).toEqual([
    ['2026-12-08', ''],
    ['2026-12-08', '13:00'],
  ])
  expect(isOpen()).toBe(false)
  expect(document.activeElement).toBe(field())
})
test('a time set first stays when a day is picked after it, and Done closes the picker', () => {
  opened({ value: '', time: '' })
  typeTime('13:00')
  click(day('2026-12-09'))
  expect(isOpen()).toBe(true)
  expect(field().value).toMatch(/13:00|1:00 PM/)
  click(chip('Done'))
  expect(isOpen()).toBe(false)
  expect(told).toEqual([
    ['2026-12-07', '13:00'],
    ['2026-12-09', '13:00'],
  ])
})
test('Today leaves a picker with a time open, and Escape closes it with nothing more said', () => {
  opened({ value: '', time: '' })
  click(chip('Today'))
  expect(isOpen()).toBe(true)
  press('Escape', day('2026-12-07'))
  expect(isOpen()).toBe(false)
  expect(document.activeElement).toBe(field())
  expect(told).toEqual([['2026-12-07', '']])
})
test('a press beside the picker closes it and keeps the day picked with the time it had', async () => {
  opened({ value: '2026-12-08', time: '09:00' })
  click(day('2026-12-10'))
  overlays.pressed({ target: document.body })
  flushSync()
  await elapse(0)
  expect(isOpen()).toBe(false)
  expect(told).toEqual([['2026-12-10', '09:00']])
})
test('once the picker closes the field shows what its owner holds, not what was picked in it', () => {
  opened({ value: '2026-12-08', time: '09:00' })
  const held = field().value
  click(day('2026-12-10'))
  expect(field().value).not.toBe(held)
  press('Escape', day('2026-12-10'))
  expect(field().value).toBe(held)
})
test('clearing a date and its time closes the picker', () => {
  opened({ value: '2026-12-08', time: '13:00' })
  click(chip('Clear'))
  expect(isOpen()).toBe(false)
  expect(told).toEqual([['', '']])
  expect(document.activeElement).toBe(field())
})
test('the arrows walk on from the day just picked', async () => {
  opened({ value: '', time: '' })
  click(day('2026-12-10'))
  press('ArrowRight')
  await elapse(0)
  expect(document.activeElement).toBe(day('2026-12-11'))
  expect(day('2026-12-11').tabIndex).toBe(0)
})
test('a date with no time closes its picker on the day picked, and has no Done', () => {
  opened({ value: '' })
  expect(document.querySelector('input[aria-label=Time]')).toBeNull()
  expect(chip('Done')).toBeUndefined()
  click(day('2026-12-08'))
  expect(isOpen()).toBe(false)
  expect(document.activeElement).toBe(field())
  opener().click()
  flushSync()
  click(chip('Today'))
  expect(isOpen()).toBe(false)
  expect(told).toEqual([
    ['2026-12-08', ''],
    ['2026-12-07', ''],
  ])
})
test('as a chip it names its day, and its picker opens from it and gives the focus back', () => {
  shown = mount(DateField, {
    target: document.body,
    props: {
      form: 'chip',
      label: 'Deadline',
      value: '2026-12-08',
      onchange: (iso: string, at: string) => told.push([iso, at]),
    },
  })
  flushSync()
  const button = document.querySelector<HTMLButtonElement>('button.orden-chip')!
  expect(button.textContent.replace(/\s+/g, ' ').trim()).toBe('Deadline Tomorrow')
  expect(document.querySelector('input')).toBeNull()
  click(button)
  expect(button.getAttribute('aria-expanded')).toBe('true')
  click(day('2026-12-10'))
  expect(button.getAttribute('aria-expanded')).toBe('false')
  expect(document.activeElement).toBe(button)
  expect(told).toEqual([['2026-12-10', '']])
})
