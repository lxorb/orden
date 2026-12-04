import { flushSync, mount, unmount } from 'svelte'
import { afterEach, expect, test } from 'vitest'
import { viewport } from '../../ui-kit/src/api'

const TimeField = (await import('./TimeField.svelte')).default
let shown: ReturnType<typeof mount> | undefined
afterEach(() => {
  if (shown) void unmount(shown)
  shown = undefined
  viewport.device = 'desktop'
  document.body.replaceChildren()
})
function field(value: string, changed: string[]) {
  shown = mount(TimeField, {
    target: document.body,
    props: { label: 'Start', value, onchange: (one: string) => changed.push(one) },
  })
  flushSync()
}
test('a time on a phone is picked on two wheels in a sheet, and no keyboard is asked for on the way', () => {
  viewport.device = 'phone'
  const changed: string[] = []
  field('09:30', changed)
  expect(document.querySelector('input')).toBeNull()
  const opener = document.querySelector<HTMLButtonElement>('button.clock')
  expect(opener?.getAttribute('aria-haspopup')).toBe('dialog')
  opener?.click()
  flushSync()
  expect([...document.querySelectorAll('[role=listbox]')].map((one) => one.getAttribute('aria-label'))).toEqual([
    'Hour',
    'Minute',
  ])
  expect(document.querySelector('[role=dialog] input, [role=dialog] textarea')).toBeNull()
  expect(document.activeElement?.closest('input, textarea')).toBeNull()
  const minutes = [...document.querySelectorAll<HTMLButtonElement>('[aria-label=Minute] [role=option]')]
  expect(minutes.find((one) => one.getAttribute('aria-selected') === 'true')?.textContent).toBe('30')
  minutes[45]?.click()
  flushSync()
  document.querySelector<HTMLButtonElement>('[data-clock-done]')?.click()
  flushSync()
  expect(changed).toEqual(['09:45'])
})
test('a time on a desktop is still typed', () => {
  const changed: string[] = []
  field('09:30', changed)
  expect(document.querySelector('input')?.getAttribute('aria-label')).toBe('Start')
})
