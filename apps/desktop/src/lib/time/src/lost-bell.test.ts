// @vitest-environment jsdom
import 'fake-indexeddb/auto'
import { expect, test, vi } from 'vitest'

async function windowOf(who: string) {
  vi.resetModules()
  const { TimeStore } = await import('./store.svelte')
  const store = new TimeStore()
  await store.opened({ owner: who, server: null, device: 'here' })
  return store
}
test('what another window wrote is shown once this one is looked at, though its word was lost', async () => {
  const [one, two] = [await windowOf('lost'), await windowOf('lost')]
  const lost = vi.spyOn(BroadcastChannel.prototype, 'postMessage').mockImplementation(() => undefined)
  const uni = one.addActivity('Uni')
  await one.keeps(() => null)
  lost.mockRestore()
  const sport = one.addActivity('Sport')
  await one.keeps(() => null)
  await vi.waitFor(() => expect(two.activity(sport.id)).not.toBeNull())
  window.dispatchEvent(new Event('focus'))
  await vi.waitFor(() => expect(two.activity(uni.id)?.name).toBe('Uni'))
  const music = one.addActivity('Music')
  await one.keeps(() => null)
  await vi.waitFor(() => expect(two.activity(music.id)).not.toBeNull())
})
