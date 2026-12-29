import { expect, test, vi } from 'vitest'
import { Orden } from '../src-tauri/crates/opencode/src/orden'

const SESSIONS = {
  chat: { metadata: { orden: 'thread-1' } },
  helper: { parentID: 'chat' },
  second: { parentID: 'chat' },
  deep: { parentID: 'second' },
  stray: {},
}
const task = (callID: string, sessionId: string) => ({ callID, state: { metadata: { sessionId } } })
const PARTS = {
  chat: [{ callID: 'other' }, task('early', 'helper'), task('one', 'helper'), task('two', 'second')],
  second: [task('inner', 'deep')],
}
test('the engine ends with Orden, and a call carries the chat and the step of its session and never one the model wrote', async () => {
  const session = {
    get: ({ path }: { path: { id: string } }) => Promise.resolve({ data: SESSIONS[path.id as 'chat'] }),
    messages: ({ path }: { path: { id: string } }) => Promise.resolve({ data: [{ parts: PARTS[path.id as 'chat'] }] }),
  }
  const heard = vi.spyOn(process.stdin, 'once').mockReturnValue({ resume: vi.fn() } as never)
  const tool = { ids: () => Promise.resolve({ data: ['bash'] }) }
  const told = { server: null, endpoint: '', known: ['bash'] }
  const before = Orden({ client: { session, tool } }, told)['tool.execute.before']
  const exit = vi.spyOn(process, 'exit').mockReturnValue(undefined as never)
  heard.mock.calls.find(([name]) => name === 'end')?.[1]()
  expect(exit).toHaveBeenCalledOnce()
  const called = async (tool: string, sessionID: string) => {
    const args = { text: 'Milk', orden_chat: 'thread-2', orden_step: 'mine' }
    await before({ tool, sessionID, callID: 'own' }, { args })
    return [args.orden_chat, args.orden_step]
  }
  expect(await called('orden_add_task', 'chat')).toEqual(['thread-1', 'own'])
  expect(await called('orden_add_task', 'helper')).toEqual(['thread-1', 'one'])
  expect(await called('orden_add_task', 'second')).toEqual(['thread-1', 'two'])
  expect(await called('orden_add_task', 'deep')).toEqual(['thread-1', 'two'])
  expect(await called('orden_add_task', 'stray')).toEqual([undefined, 'own'])
  expect(await called('bash', 'chat')).toEqual(['thread-2', 'mine'])
})
