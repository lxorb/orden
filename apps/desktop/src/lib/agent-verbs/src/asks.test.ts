import { NEVER_OVER } from '@orden/contracts'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { Call } from './call'

const sent: { command: string; args: Record<string, unknown> }[] = []
vi.mock('../../platform/src/api', () => ({
  invoke: (command: string, args: Record<string, unknown>) => {
    sent.push({ command, args })
    return Promise.resolve({ status: 'ok' })
  },
}))
const { permitted } = await import('./asks')
const { account } = await import('../../accounts/src/api')
const CALL = { run: 1, of: 'this call' }
const GRANT = {
  id: 'orden-cc',
  builtIn: false,
  name: 'Claude Code',
  scopes: [],
  spaces: 'all' as const,
  mode: 'confirm' as const,
  programs: [],
  sites: {},
}
function call(caller: Call['caller']): Call {
  return { verb: 'write_note', args: { path: 'Plan.md' }, caller, over: NEVER_OVER }
}
beforeEach(() => {
  sent.length = 0
})
describe('a question names the call that raised it', () => {
  test('it carries the signed call and its verb, and says no agent or thread of its own', async () => {
    await permitted(call({ agent: GRANT, thread: 'thread-a', call: CALL }), 'writing', 'Write Plan.md')
    expect(sent).toMatchObject([{ command: 'agents_ask', args: { call: CALL, verb: 'write_note' } }])
    expect(Object.keys(sent[0]?.args ?? {})).toEqual(['call', 'category', 'summary', 'verb', 'key'])
  })
  test('what one person allowed is asked again of the next one who signs in (lxorb/orden-issues#2512)', async () => {
    for (const id of ['ana', 'ana', 'bo']) {
      account.user = { id, email: `${id}@example.com`, name: null }
      await permitted(call({ agent: GRANT, call: CALL }), 'publishing', 'Post')
    }
    const [first, again, other] = sent.map((one) => one.args.key)
    expect([again === first, other === first]).toEqual([true, false])
  })
  test('one Allow covers only the verb it was shown for, whoever is signed in', async () => {
    for (const user of [{ id: 'user:ana', email: 'ana@example.com', name: null }, null]) {
      account.user = user
      await permitted(call({ agent: GRANT, call: CALL }), 'writing', 'Write Plan.md')
    }
    expect(sent.map((one) => String(one.args.key).split(':')[0])).toEqual(['write_note', 'write_note'])
  })
  test('a command is named with its question, so an Always for one is none for another', async () => {
    for (const id of ['theme:dark', 'archive']) {
      await permitted(
        {
          verb: 'run_command',
          args: { id },
          caller: { agent: GRANT, thread: 'thread-a', call: CALL },
          over: NEVER_OVER,
        },
        null,
        id,
      )
    }
    expect(sent.map((one) => one.args.verb)).toEqual(['run_command@theme:dark', 'run_command@archive'])
  })
})
