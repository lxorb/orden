import { expect, test, vi } from 'vitest'

const started = vi.hoisted(() => ({ count: 0 }))
vi.mock('../../src/lib/pane-tree/src/api', async (original) => ({
  ...(await original<typeof import('../../src/lib/pane-tree/src/api')>()),
  surfacesWarm: () =>
    Promise.resolve({
      warmSurfaces: () => {
        started.count += 1
        return () => undefined
      },
    }),
}))
const { warmDoors } = await import('../../src/lib/features')
const { startup } = await import('../../src/lib/launch/src/api')

test('the doors opened at idle after start begin warming the surfaces of the tabs, once', async () => {
  expect(started.count).toBe(0)
  void warmDoors()
  void startup.shown()
  await vi.waitFor(() => expect(started.count).toBe(1), { timeout: 20000 })
})
