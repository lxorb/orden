import { expect, test, vi } from 'vitest'
import type { Heard } from './session'

const line = (event: object): Heard => ({ kind: 'line', line: JSON.stringify(event) })
const delta = { type: 'text_delta', text: 'Half of the ans' }
const said = line({ type: 'stream_event', event: { type: 'content_block_delta', delta } })
const gone = (code: number | null): Heard => ({ kind: 'end', end: { code, timedOut: false, stopped: false, err: '' } })
let program: Heard[] = []
let stopper = new AbortController()
let until = ''
const steps: string[] = []
const step = <T>(name: string, value: T): Promise<T> => {
  steps.push(name)
  if (name === until) stopper.abort()
  return Promise.resolve(value)
}
vi.mock('./session', () => ({
  openSession: () =>
    step('open', { say: ({ kind }: { kind: string }) => step(kind, null), close: () => step('close', null) }),
  started: (_tool: string, hear: (said: Heard) => void) => {
    for (const one of program) hear(one)
    return step('asked', '1')
  },
}))
vi.mock('../store.svelte', () => ({ ai: { login: () => step('login', 'claude-code/its-own') } }))
vi.mock('../../../platform/src/api', () => ({
  isDesktop: true,
}))
const { askLocal } = await import('./ask')
const provider = { id: 'claude-code', name: 'Claude Code', kind: 'claude-code' as const, model: '' }
const asked = () =>
  askLocal({ provider, model: '', messages: [{ role: 'user', content: 'Why?' }], signal: stopper.signal })
test.each([null, 0, 1])('a program gone with %j before it said it was finished gives no answer', async (code) => {
  program = [said, gone(code)]
  await expect(asked()).rejects.toThrow('closed before the answer was finished')
  program = [said, line({ type: 'result', is_error: false }), gone(code)]
  expect(await asked()).toBe('Half of the ans')
})
test.each([
  ['claude-code', 'login', []],
  ['codex', 'login', []],
  ['codex', 'open', ['open', 'close']],
] as const)('a question to %s stopped at its %s is never put to the program', async (kind, at, after) => {
  steps.length = 0
  until = at
  stopper = new AbortController()
  const { signal } = stopper
  await expect(askLocal({ provider: { ...provider, kind }, model: '', messages: [], signal })).rejects.toThrow(
    'stopped',
  )
  expect(steps).toEqual(['login', ...after])
})
