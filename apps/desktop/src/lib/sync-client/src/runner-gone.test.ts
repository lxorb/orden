import '../../sync-ports'
import { afterEach, describe, expect, test, vi } from 'vitest'

const { memoryStorage } = await import('../../../../test/disk')
vi.stubGlobal('localStorage', memoryStorage())
const { runner } = await import('./runner.svelte')
const { keptAway } = await import('../../away/src/api')
afterEach(async () => {
  await runner.stop()
  vi.restoreAllMocks()
})
describe('a note kept away that the account no longer holds (#2348)', () => {
  test('is let go, and the device is not taken for offline', async () => {
    const letGo = vi.spyOn(keptAway, 'letGoUnder').mockImplementation(() => undefined)
    runner.runs({
      awayAt: (path: string) => ({ id: 'n1', path, size: 1, modified: 1 }),
      fetch: () => Promise.resolve('gone' as const),
      quit: () => Promise.resolve(),
      stop: () => undefined,
      core: { store: { close: () => Promise.resolve() } },
    } as never)
    expect(await keptAway.bringBack('/s/Plan.md')).toBe(true)
    expect(letGo).toHaveBeenCalledWith('/s/Plan.md')
    expect(keptAway.offline).toBe(false)
  })
})
