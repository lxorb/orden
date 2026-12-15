import { describe, expect, test, vi } from 'vitest'

let answer: () => Promise<unknown> = () => Promise.reject(new Error('the engine is gone'))
vi.mock('../../platform/src/api', () => ({ invoke: () => answer() }))
const { agentArguments } = await import('../src/api')

describe('the table of tools an agent’s call is held to', () => {
  test('a table that cannot be read runs nothing, and is asked for again on the next call', async () => {
    expect(await agentArguments('list_notes', {})).toEqual({
      refused: 'the table of tools could not be read, so list_notes was not run',
      code: 'failed',
    })
    answer = () =>
      Promise.resolve([{ name: 'list_notes', inputSchema: { properties: { folder: { type: 'string' } } } }])
    expect(await agentArguments('list_notes', { folder: null })).toEqual({ args: {} })
    expect(await agentArguments('list_notes', { folders: 'x' })).toEqual({
      refused: 'list_notes takes no folders.',
      code: 'bad_arguments',
    })
    expect(await agentArguments('read_secret', {})).toEqual({
      refused: 'read_secret has no schema in the table of tools, so it was not run',
      code: 'failed',
    })
  })
})
