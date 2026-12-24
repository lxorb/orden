import { expect, test, vi } from 'vitest'

class FakeChannel {
  onmessage: (value: unknown) => void = () => undefined
}
const asked: string[] = []
const answers = new Map<string, () => void>()
const opened: Record<string, unknown>[] = []
async function fakeInvoke(command: string, args: Record<string, unknown> = {}): Promise<unknown> {
  if (command === 'ai_cli_open') {
    opened.push(args.opening as Record<string, unknown>)
    return null
  }
  const say = args.say as { kind: string } | undefined
  const name = say ? say.kind : command
  asked.push(name)
  if (name === 'interrupt') throw new Error('not answering')
  await new Promise<void>((done) => answers.set(name, done))
  return null
}
vi.mock('../../../crate/src/native', () => ({ Channel: FakeChannel }))
vi.mock('../../../platform/src/tauri', async (original) => ({
  ...(await original<typeof import('../../../platform/src/tauri')>()),
  invoke: fakeInvoke,
}))
const { openSession } = await import('./session')
const settle = () => new Promise((done) => setTimeout(done, 0))
const opening = {
  tool: 'codex',
  login: 'codex/its-own',
  agent: { id: 'cx', name: 'Codex' },
  mode: 'auto',
  model: null,
  effort: null,
} as const
test('what is said to a session reaches it one at a time, in the order it was said', async () => {
  const session = await openSession(opening, () => undefined)
  const model = session.say({ kind: 'model', model: 'gpt' })
  const interrupt = session.say({ kind: 'interrupt' })
  const turn = session.say({ kind: 'turn', text: 'hi', images: [] })
  const closed = session.close()
  await settle()
  expect(asked).toEqual(['model'])
  answers.get('model')?.()
  await model
  await expect(interrupt).rejects.toThrow('not answering')
  await settle()
  expect(asked).toEqual(['model', 'interrupt', 'turn'])
  answers.get('turn')?.()
  await turn
  await settle()
  expect(asked).toEqual(['model', 'interrupt', 'turn', 'ai_cli_close'])
  answers.get('ai_cli_close')?.()
  await closed
})
test('a session of an account the vault moved to a fresh id goes by the agent rights it had, as that account', async () => {
  const { keepMoves } = await import('../moves')
  keepMoves({ cx: 'cx-2' })
  await openSession({ ...opening, agent: { id: 'cx-2', name: 'Codex' } }, () => undefined)
  expect(opened.at(-1)).toMatchObject({ agent: { id: 'cx', name: 'Codex' }, home: 'its-own' })
})
test('a session is opened with the tools, the thread and the space it was given, and names none it was not', async () => {
  const given = [{ only: ['task_set'] }, { only: [] }, { thread: 't1', space: 'work' }]
  for (const one of given) {
    await openSession({ ...opening, ...one }, () => undefined)
    expect(opened.at(-1)).toMatchObject(one)
  }
  await openSession(opening, () => undefined)
  expect(Object.keys(opened.at(-1) ?? {}).sort()).toEqual(['agent', 'effort', 'home', 'mode', 'model', 'tool'])
})
