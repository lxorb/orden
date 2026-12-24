import { flushSync } from 'svelte'
import { expect, test, vi } from 'vitest'

vi.mock('../../opencode-client/src/api', () => ({
  openCodeStatus: () => Promise.resolve({ state: 'off' }),
  startOpenCode: start,
  opencode: {
    providers: () => Promise.resolve({ all: [], connected: ['openai'], default: {} }),
    authMethods: () => Promise.resolve({ anthropic: [{ type: 'oauth', label: 'Claude' }] }),
    agents: () => Promise.resolve([]),
  },
}))
const { gate, start } = vi.hoisted(() => ({ gate: { on: true }, start: vi.fn(() => Promise.resolve()) }))
vi.mock('../../gates/src/api', () => ({
  opencodeOn: () => gate.on,
}))
const { engine } = await import('../../opencode-client/src/api')
const { fieldsIn } = await import('./opencode-settings.svelte')
const status = { version: '1', installed: true, bytes: 1, source: '', background: true, downloading: false }
test('OpenCode is not started by its settings while it is not switched on', async () => {
  gate.on = false
  engine.status = { ...status, usable: true }
  flushSync()
  await new Promise((done) => setTimeout(done))
  expect(start).not.toHaveBeenCalled()
  gate.on = true
})
test('the providers are read once OpenCode is there, however it got there', async () => {
  const says = () => fieldsIn('Providers')().map((one) => 'get' in one && one.get())
  engine.status = { ...status, usable: false }
  flushSync()
  expect(says()).toEqual(['Download'])
  engine.status = { ...status, usable: true }
  flushSync()
  await vi.waitFor(() => expect(says().slice(0, 3)).toEqual(['Sign in', 'Signed in', 'Add key']))
})
