import { flushSync, mount, unmount } from 'svelte'
import { expect, test } from 'vitest'
import { Wheel } from '../src/api'

test('a wheel says what it is turned to at once, not once it has come to rest', () => {
  const told: number[] = []
  const props = { label: 'Hour', words: ['0', '1', '2', '3'], at: 0, onpick: (at: number) => told.push(at) }
  const wheel = mount(Wheel, { target: document.body, props })
  flushSync()
  const turns = document.querySelector<HTMLElement>('[data-wheel]')
  if (!turns) throw new Error('no wheel')
  for (const one of turns.children) Object.defineProperty(one, 'offsetHeight', { value: 40 })
  turns.scrollTop = 80
  turns.dispatchEvent(new Event('scroll'))
  void unmount(wheel)
  expect(told).toEqual([2])
})
