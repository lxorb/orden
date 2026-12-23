import { mount, unmount } from 'svelte'
import { expect, test, vi } from 'vitest'
import { elapse, settle } from '../../../../../test/effects/settle'

const world = vi.hoisted(() => ({ over: (): void => undefined, keep: vi.fn(() => Promise.resolve(['the file'])) }))
vi.mock('../voice', () => ({
  recordVoice: (_into: unknown, over: () => void) => {
    world.over = over
    return Promise.resolve({ keep: world.keep, drop: () => Promise.resolve() })
  },
}))
const Recorder = (await import('./Recorder.svelte')).default
test('a voice message that ended by itself stands still, and is sent as it is (lxorb/orden-issues#2696)', async () => {
  vi.useFakeTimers()
  await elapse(1)
  const target = document.body.appendChild(document.createElement('div'))
  const onsend = vi.fn()
  const shown = mount(Recorder, { target, props: { who: 'ana', draft: 'd', onsend, ondone: () => undefined } })
  await settle()
  const time = () => target.querySelector('.time')?.textContent
  await elapse(3_000)
  const ran = time()
  expect(target.querySelector('.dot')).not.toBeNull()
  world.over()
  await elapse(3_600_000)
  expect([time(), target.querySelector('.dot'), onsend.mock.calls]).toEqual([ran, null, []])
  target.querySelector<HTMLButtonElement>('button[aria-label=Send]')?.click()
  await settle()
  expect(onsend).toHaveBeenCalledWith(['the file'])
  await unmount(shown)
  target.remove()
  vi.useRealTimers()
})
