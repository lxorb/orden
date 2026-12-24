import { NEVER_OVER } from '@orden/contracts'
import { describe, expect, test } from 'vitest'
import { answerTheCrate, hostVerbs } from '../src/api'

const READER = { agent: null }
describe('the host', () => {
  test('a verb told too little answers a refusal and never throws', async () => {
    expect(await hostVerbs.workspace_tabs('workspace_tabs', {}, READER, NEVER_OVER)).toMatchObject({
      ok: false,
      code: 'bad_arguments',
    })
  })
  test('the crate asks only what the host answers', () => {
    expect(() => answerTheCrate('agent.nothing', {})).toThrow('there is no verb called')
  })
})
