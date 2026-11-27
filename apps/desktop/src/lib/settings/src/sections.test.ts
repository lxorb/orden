import { beforeEach, describe, expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/disk'

vi.mock('../../platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/tauri')>()),
  invoke: () => Promise.resolve(null),
}))
vi.stubGlobal('localStorage', memoryStorage())
const { viewport } = await import('../../ui-kit/src/viewport.svelte')
const { GROUP_NAMES, sectionGroups } = await import('./sections')
const listed = () =>
  sectionGroups()
    .flat()
    .map((one) => one.id)
beforeEach(() => {
  viewport.device = 'desktop'
})
describe('the list (#2581)', () => {
  test('offers no Mobile section on a laptop, a phone or a tablet', () => {
    for (const device of ['desktop', 'phone', 'tablet'] as const) {
      viewport.device = device
      expect(listed()).not.toContain('mobile')
      expect(listed()).toContain('shortcuts')
      expect(listed()).toContain('editor')
    }
  })
})
describe('the Archived spaces section', () => {
  test('is offered beside Recently deleted', () => {
    expect(listed().indexOf('archived')).toBe(listed().indexOf('trash') + 1)
  })
})
describe('the groups of the list', () => {
  test('each carry a heading of their own (#2580)', () => {
    expect(GROUP_NAMES).toHaveLength(sectionGroups().length)
    expect(new Set(GROUP_NAMES).size).toBe(GROUP_NAMES.length)
    for (const name of GROUP_NAMES) expect(name.trim()).not.toBe('')
  })
})
