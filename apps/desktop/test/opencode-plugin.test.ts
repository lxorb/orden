import { expect, test } from 'vitest'
import { Orden } from '../src-tauri/crates/opencode/src/orden'

const SESSIONS = {
  chat: { metadata: { orden: 'thread-1' } },
  helper: { parentID: 'chat' },
  stray: {},
}
test('a call of Orden carries the chat of its session, a helper’s too, and never the one the model wrote', async () => {
  const session = {
    get: ({ path }: { path: { id: string } }) => Promise.resolve({ data: SESSIONS[path.id as 'chat'] }),
  }
  const before = Orden({ client: { session } }, { server: null })['tool.execute.before']
  const called = async (tool: string, sessionID: string) => {
    const args = { text: 'Milk', orden_chat: 'thread-2' }
    await before({ tool, sessionID }, { args })
    return args.orden_chat
  }
  expect(await called('orden_add_task', 'chat')).toBe('thread-1')
  expect(await called('orden_add_task', 'helper')).toBe('thread-1')
  expect(await called('orden_add_task', 'stray')).toBeUndefined()
  expect(await called('bash', 'chat')).toBe('thread-2')
})
