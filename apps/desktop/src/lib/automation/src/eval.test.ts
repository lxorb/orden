import { describe, expect, test, vi } from 'vitest'
import { providePort } from '@orden/contracts'

vi.mock('../../link-index/src/api', () => ({ links: {} }))
vi.mock('../../platform/src/tauri', () => ({ invoke: () => Promise.resolve(null) }))
vi.mock('../../workspace/src/api', () => ({ workspace: {} }))
const panel = {
  running: false,
  ended: 'whole' as const,
  hits: [],
  ordering: { sort: 'relevance' as const, descending: false },
  ask: () => undefined,
  setSort: () => undefined,
}
providePort('search', { panel, show: () => undefined, fromView: () => undefined })
const { evaluate } = await import('./eval')
describe('a script run with eval', () => {
  test('hands the script the search panel the search port gives, as it is', async () => {
    await evaluate('orden.search.seen = true')
    expect(Reflect.get(panel, 'seen')).toBe(true)
  })
  test('hands the script the web pages the web tab gives, as they are', async () => {
    const pages = { of: () => ({ url: 'https://orden.so/' }) }
    const stop = providePort('web.scripts', { pages })
    expect(await evaluate('orden.pages.of().url')).toBe('https://orden.so/')
    stop()
  })
})
