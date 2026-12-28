import { flushSync, mount, unmount } from 'svelte'
import { expect, test, vi } from 'vitest'
import { reactive } from '../../../../test/effects/runes.svelte'

const motion = { matches: false }
vi.stubGlobal('matchMedia', () => motion)
vi.stubGlobal('IntersectionObserver', function (told: (entries: { isIntersecting: boolean }[]) => void) {
  return { observe: () => told([{ isIntersecting: true }]), disconnect: () => undefined }
})
const { Mascot } = await import('../src/api')
interface Shown {
  mood: 'happy' | 'sleepy'
}
const face = (props: Shown) => {
  const target = document.createElement('div')
  const made = mount(Mascot, { target, props })
  flushSync()
  return { lines: () => target.querySelector('svg')?.innerHTML, gone: () => void unmount(made) }
}

test('a face that has moved shows its new mood at rest once movement is not wanted', async () => {
  const props = reactive<Shown>({ mood: 'happy' })
  const moved = face(props)
  const first = moved.lines()
  await vi.waitFor(() => expect(moved.lines()).not.toBe(first))
  motion.matches = true
  props.mood = 'sleepy'
  flushSync()
  const still = face({ mood: 'sleepy' })
  expect(moved.lines()).toBe(still.lines())
  moved.gone()
  still.gone()
})
