import { expect, test, vi } from 'vitest'
import type { Heard } from './session'

const line = (event: object): Heard => ({ kind: 'line', line: JSON.stringify(event) })
const delta = { type: 'text_delta', text: 'Half of the ans' }
const said = line({ type: 'stream_event', event: { type: 'content_block_delta', delta } })
const gone = (code: number | null): Heard => ({ kind: 'end', end: { code, timedOut: false, stopped: false, err: '' } })
let program: Heard[] = []
vi.mock('./session', () => ({
  started: (_tool: string, _command: string, _args: object, hear: (said: Heard) => void) => {
    for (const one of program) hear(one)
    return Promise.resolve('1')
  },
}))
vi.mock('../store.svelte', () => ({ ai: { login: () => Promise.resolve('claude-code/its-own') } }))
vi.mock('../../../platform/src/api', async (original) => ({ ...(await original<object>()), isDesktop: true }))
const { askLocal } = await import('./ask')
const provider = { id: 'claude-code', name: 'Claude Code', kind: 'claude-code' as const, model: '' }
const asked = () => askLocal({ provider, model: '', messages: [{ role: 'user', content: 'Why?' }] })
test.each([null, 0, 1])('a program gone with %j before it said it was finished gives no answer', async (code) => {
  program = [said, gone(code)]
  await expect(asked()).rejects.toThrow('closed before the answer was finished')
  program = [said, line({ type: 'result', is_error: false }), gone(code)]
  expect(await asked()).toBe('Half of the ans')
})
