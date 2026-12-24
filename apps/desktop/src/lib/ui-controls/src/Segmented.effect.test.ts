import { flushSync, mount, unmount } from 'svelte'
import { afterEach, expect, test, vi } from 'vitest'

const { Segmented } = await import('./api')
const OPTIONS = [
  { value: 'day', label: 'Day' },
  { value: 'week', label: 'Week' },
]
let shown: Record<string, unknown> | undefined
afterEach(() => {
  if (shown) void unmount(shown)
})
function drawn(props: { label: string } | { tabs: true }) {
  shown = mount(Segmented, { target: document.body, props: { options: OPTIONS, value: 'week', onpick, ...props } })
  flushSync()
  return document.body.querySelector<HTMLElement>('.orden-segmented')!
}
const onpick = vi.fn()
test.each([
  [{ label: 'Range' }, 'radiogroup', 'radio', 'aria-checked', 1],
  [{ tabs: true as const, still: true, data: 'data-range' }, 'tablist', 'tab', 'aria-selected', 0],
])('a row of choices says which one is on: %o', (props, role, each, state, thumbs) => {
  const row = drawn(props)
  expect(row.getAttribute('role')).toBe(role)
  const [day, week] = row.querySelectorAll<HTMLElement>(`button[role=${each}]`)
  expect([day?.getAttribute(state), week?.getAttribute(state)]).toEqual(['false', 'true'])
  expect(day?.getAttribute('data-range')).toBe('data' in props ? 'day' : null)
  expect(row.querySelectorAll('.orden-segmented-thumb')).toHaveLength(thumbs)
  day?.click()
  expect(onpick).toHaveBeenLastCalledWith('day', day)
})
