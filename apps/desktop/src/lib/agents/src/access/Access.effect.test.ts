import { mount, unmount } from 'svelte'
import { expect, test, vi } from 'vitest'

const writes = vi.hoisted(() => [] as { on: unknown; done: () => void }[])
vi.mock('../../../platform/src/api', async (original) => ({
  ...(await original<typeof import('../../../platform/src/api')>()),
  isDesktop: true,
  platform: () => 'linux',
  invoke: (command: string, args?: { on?: unknown }) => {
    if (command === 'ai_cli_enroll_read') return Promise.resolve({ offered: true, on: true })
    if (command !== 'ai_cli_enroll_write') return Promise.resolve(null)
    return new Promise<void>((done) => writes.push({ on: args?.on, done }))
  },
}))
vi.mock('../crate', () => ({ reach: { crate: null } }))
const { default: Access } = await import('./Access.svelte')
test('the switch for agents that connect on their own turns once the setting is written', async () => {
  const target = document.createElement('div')
  document.body.append(target)
  const shown = mount(Access, { target, intro: false })
  const knob = () => target.querySelector<HTMLElement>('[role="switch"][aria-label^="Agents on this computer"]')
  const shows = () => knob()?.getAttribute('aria-checked')
  await vi.waitFor(() => expect(shows()).toBe('true'))
  knob()?.click()
  await vi.waitFor(() => expect(writes.map((one) => one.on)).toEqual([false]))
  expect(shows()).toBe('true')
  writes[0]?.done()
  await vi.waitFor(() => expect(shows()).toBe('false'))
  void unmount(shown)
  target.remove()
})
