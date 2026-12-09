import { flushSync, mount, unmount } from 'svelte'
import { afterEach, expect, test, vi } from 'vitest'
import { chooseWeekStart } from '../../week/src/api'
import Calendar from './Calendar.svelte'
import { elapse } from '../../../../test/effects/settle'

let shown: ReturnType<typeof mount> | undefined
afterEach(() => {
  if (shown) void unmount(shown)
  chooseWeekStart(null)
  vi.useRealTimers()
})
const firsts = () => [
  document.querySelector('th')?.getAttribute('abbr'),
  document.querySelector<HTMLElement>('[data-day]')?.dataset.day,
]
test('a calendar starts its weeks on the day chosen, and follows a change while it is open', () => {
  chooseWeekStart(1)
  shown = mount(Calendar, { target: document.body, props: { value: '2026-12-08', onpick: () => undefined } })
  flushSync()
  expect(firsts()).toEqual(['Monday', '2026-11-30'])
  chooseWeekStart(0)
  flushSync()
  expect(firsts()).toEqual(['Sunday', '2026-11-29'])
})
const day = (iso: string) => document.querySelector<HTMLButtonElement>(`[data-day="${iso}"]`)!
const off = (iso: string) => day(iso).getAttribute('aria-disabled') === 'true'
test('a calendar from today does not pick a day that has passed, reaches it with the keys, and moves on at midnight', async () => {
  vi.useFakeTimers({ now: new Date(2026, 11, 9, 23, 59, 30) })
  const onpick = vi.fn()
  shown = mount(Calendar, { target: document.body, props: { value: '', fromToday: true, autofocus: true, onpick } })
  flushSync()
  expect([off('2026-12-08'), off('2026-12-09'), off('2026-12-10')]).toEqual([true, false, false])
  day('2026-12-09').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }))
  await elapse(0)
  expect(document.activeElement).toBe(day('2026-12-08'))
  day('2026-12-08').click()
  expect(onpick).not.toHaveBeenCalled()
  day('2026-12-09').click()
  expect(onpick).toHaveBeenLastCalledWith('2026-12-09')
  await elapse(31_000)
  flushSync()
  expect([off('2026-12-09'), off('2026-12-10')]).toEqual([true, false])
  expect(day('2026-12-10').getAttribute('aria-current')).toBe('date')
})
test('a calendar with no bound picks any day, and a bound one keeps the passed day it already holds', () => {
  vi.useFakeTimers({ now: new Date(2026, 11, 9, 12), toFake: ['Date'] })
  shown = mount(Calendar, { target: document.body, props: { value: '2026-12-02', onpick: () => undefined } })
  flushSync()
  expect(document.querySelector('[aria-disabled]')).toBeNull()
  void unmount(shown)
  shown = mount(Calendar, {
    target: document.body,
    props: { value: '2026-12-02', fromToday: true, onpick: () => undefined },
  })
  flushSync()
  expect([off('2026-12-01'), off('2026-12-02'), off('2026-12-03')]).toEqual([true, false, true])
})
