import { describe, expect, test, vi } from 'vitest'
import { providePort } from '@orden/contracts'

const answers: unknown[] = []
vi.mock('../../platform/src/tauri', () => ({
  invoke: () => Promise.resolve(answers.shift() ?? null),
}))
const panel = {
  running: false,
  ended: 'whole' as const,
  hits: [],
  ordering: { sort: 'relevance' as const, descending: false },
  ask: () => undefined,
  setSort: () => undefined,
}
providePort('search', { panel: () => Promise.resolve(panel), show: () => undefined, fromView: () => undefined })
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
  test.each(['write_note', 'write_bytes', 'delete_note', 'trash_item'])(
    'throws when the app did not take %s, however the script came by its name',
    async (command) => {
      const ask = `const [verb, call] = ['${command}', orden.invoke]; return await call(verb, { path: '/a.md' })`
      const now = { kind: 'gone' }
      for (const answer of [null, 'changed', { now }, { took: false, now }, { took: null, now }]) {
        answers.push(answer)
        await expect(evaluate(ask), JSON.stringify(answer)).rejects.toThrow()
      }
      answers.push({ took: true, now })
      expect(await evaluate(ask)).toEqual({ took: true, now })
      expect(await evaluate("orden.invoke('read_note', { path: '/a.md' })")).toBeNull()
    },
  )
})
