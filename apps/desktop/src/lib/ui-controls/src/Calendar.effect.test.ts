import { flushSync, mount, unmount } from 'svelte'
import { afterEach, expect, test } from 'vitest'
import { chooseWeekStart } from '../../week/src/api'
import Calendar from './Calendar.svelte'

let shown: ReturnType<typeof mount> | undefined
afterEach(() => {
  if (shown) void unmount(shown)
  chooseWeekStart(null)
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
