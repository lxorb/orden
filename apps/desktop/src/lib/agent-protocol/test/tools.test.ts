import { expect, test } from 'vitest'
import { agentArguments } from '../src/api'

test('an agent’s call is held to its tool’s schema, and one with no schema is not run', () => {
  expect(agentArguments('list_notes', { folder: null })).toEqual({ args: {} })
  expect(agentArguments('list_notes', { folders: 'x' })).toEqual({
    refused: 'list_notes takes no folders.',
    code: 'bad_arguments',
  })
  expect(agentArguments('read_secret', {})).toEqual({
    refused: 'read_secret has no schema in the table of tools, so it was not run',
    code: 'failed',
  })
})
