import { describe, expect, test, vi } from 'vitest'
import { memoryStorage } from './disk'

const asked = vi.hoisted((): string[] => [])
const held = new Map<string, string>()
vi.stubGlobal('localStorage', memoryStorage(held))
vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (X11; Linux x86_64)', language: 'en' })
vi.mock('../src/lib/platform/src/tauri', async (actual) => ({
  ...(await actual<typeof import('../src/lib/platform/src/tauri')>()),
  isDesktop: true,
  platform: () => 'linux',
  invoke: (command: string) => {
    asked.push(command)
    if (command === 'gpu_chosen') return Promise.resolve(true)
    if (command === 'gpu_line') return Promise.resolve('A card')
    return Promise.reject(new Error('no crate'))
  },
}))
const { preferences } = await import('../src/lib/settings/src/preferences')
const { search } = await import('../src/lib/settings/src/settings-search')
await import('../src/lib/web-tab/src/api')
await (await import('@orden/contracts')).registered()
const found = (query: string) =>
  search(query, preferences(), []).map((hit) => (hit.kind === 'field' ? hit.field.label : ''))
describe('the Browser rows', () => {
  test('are found by a search, like every other row', () => {
    expect(found('search engine')).toContain('Search engine')
  })
  test('but not the address of a custom engine while none is chosen', () => {
    expect(found('search address')).toEqual([])
  })
})
describe('the rows that ask before several files change', () => {
  test('are found by a search, and turning one back on asks again', async () => {
    expect(found('confirm')).toEqual(
      expect.arrayContaining(
        ['moving', 'copying', 'deleting', 'archiving', 'restoring'].map((one) => `Ask before ${one}`),
      ),
    )
    const { modes } = await import('../src/lib/modes/src/api')
    const row = preferences()
      .flatMap((pane) => pane.groups.flatMap((group) => group.fields))
      .find((field) => field.key === 'general.confirmDelete')
    if (row?.kind !== 'switch') throw new Error('no row')
    modes.setConfirm('confirmDelete', false)
    expect(row.get()).toBe(false)
    row.set(true)
    expect(modes.confirmDelete).toBe(true)
  })
})
describe('the hardware acceleration row', () => {
  test('asks the graphics state once, however often the panes are built', async () => {
    for (let pass = 0; pass < 5; pass++) preferences()
    await vi.waitFor(() => expect(asked).toContain('gpu_line'))
    expect(asked.filter((one) => one === 'gpu_chosen')).toHaveLength(1)
  })
})
describe('the first day of the week', () => {
  test('is found by a search, starts as the system has it and takes a day', async () => {
    expect(found('monday')).toContain('First day of the week')
    const { weekChosen } = await import('../src/lib/week/src/api')
    const row = preferences()
      .flatMap((pane) => pane.groups.flatMap((group) => group.fields))
      .find((field) => field.key === 'general.weekStart')
    if (row?.kind !== 'select') throw new Error('no row')
    expect(row.get()).toBe(row.initial)
    row.set('0')
    expect([row.get(), weekChosen()]).toEqual(['0', 0])
    row.set('null')
    expect(weekChosen()).toBeNull()
  })
})
