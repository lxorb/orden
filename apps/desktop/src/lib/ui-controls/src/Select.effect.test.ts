import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

const Select = (await import('./Select.svelte')).default
const OPTIONS = [
  { value: 'simplelogin', label: 'SimpleLogin' },
  { value: 'addy', label: 'addy.io' },
]
let card: HTMLElement
let close: (() => void) | undefined
const onchange = vi.fn()
beforeEach(() => {
  card = document.createElement('div')
  card.style.overflow = 'hidden'
  document.body.append(card)
  const shown = mount(Select, {
    target: card,
    props: { value: 'simplelogin', options: OPTIONS, label: 'Alias service', onchange },
    intro: false,
  })
  close = () => void unmount(shown)
})
afterEach(() => {
  close?.()
  card.remove()
  onchange.mockReset()
})
test('the open list hangs outside the card that would clip it, and still chooses', () => {
  const trigger = card.querySelector<HTMLButtonElement>('[role="combobox"]')
  trigger?.click()
  flushSync()
  const list = document.querySelector<HTMLElement>('[role="listbox"]')
  expect(list).not.toBeNull()
  expect(card.contains(list)).toBe(false)
  expect(list?.parentElement?.style.position).toBe('fixed')
  expect(trigger?.getAttribute('aria-expanded')).toBe('true')
  const addy = [...(list?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])].find((one) =>
    one.textContent.includes('addy.io'),
  )
  addy?.click()
  flushSync()
  expect(onchange).toHaveBeenCalledWith('addy')
  expect(trigger?.getAttribute('aria-expanded')).toBe('false')
})
test('an option drawn with an icon shows it in the list and, chosen, on the control', () => {
  const host = document.body.appendChild(document.createElement('div'))
  const shown = mount(Select, {
    target: host,
    props: {
      value: 'here',
      options: [
        { value: 'here', label: 'Here', icon: [['path', { d: 'M1 1h2' }]], tint: 'green' },
        { value: 'gone', label: 'Gone', icon: [['path', { d: 'M3 3h2' }]], tint: 'gray' },
      ],
      label: 'Status',
      onchange,
    },
    intro: false,
  })
  expect(host.querySelector('.trigger .glyph path')?.getAttribute('d')).toBe('M1 1h2')
  host.querySelector<HTMLButtonElement>('[role="combobox"]')?.click()
  flushSync()
  const glyphs = [...document.querySelectorAll<HTMLElement>('[role="option"] .glyph')]
  expect(glyphs.map((one) => [one.style.color, one.querySelector('path')?.getAttribute('d')])).toEqual([
    ['green', 'M1 1h2'],
    ['gray', 'M3 3h2'],
  ])
  void unmount(shown)
  host.remove()
})
