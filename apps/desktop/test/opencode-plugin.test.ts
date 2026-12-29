import { expect, test, vi } from 'vitest'
import { Orden } from '../src-tauri/crates/opencode/src/orden'

const SESSIONS = {
  chat: { metadata: { orden: 'thread-1' } },
  helper: { parentID: 'chat' },
  stray: {},
}
test('the engine ends with Orden, and a call carries the chat of its session and never one the model wrote', async () => {
  const session = {
    get: ({ path }: { path: { id: string } }) => Promise.resolve({ data: SESSIONS[path.id as 'chat'] }),
  }
  const heard = vi.spyOn(process.stdin, 'once').mockReturnValue({ resume: vi.fn() } as never)
  const tool = { ids: () => Promise.resolve({ data: ['bash'] }) }
  const told = { server: null, endpoint: '', known: ['bash'] }
  const before = Orden({ client: { session, tool } }, told)['tool.execute.before']
  const exit = vi.spyOn(process, 'exit').mockReturnValue(undefined as never)
  heard.mock.calls.find(([name]) => name === 'end')?.[1]()
  expect(exit).toHaveBeenCalledOnce()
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
