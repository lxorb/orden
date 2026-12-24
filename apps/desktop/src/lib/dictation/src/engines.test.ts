import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/storage'
import { settle } from '../../../../test/effects/settle'

const world = vi.hoisted(() => ({
  token: null as string | null,
  provider: null as object | null,
  native: false,
  os: '',
  phone: false,
  desktop: false,
  stored: new Map<string, string>(),
  invoked: [] as string[],
}))
vi.mock('../../accounts/src/account.svelte', () => ({
  account: {
    get me() {
      return world.token
    },
  },
}))
vi.mock('../../ai-providers/src/api', () => ({ transcriberNow: () => world.provider }))
vi.mock('../../platform/src/mobile-bridge', () => ({
  method: (name: string) => (name === 'dictates' && world.phone ? () => true : undefined),
}))
vi.mock('../../platform/src/tauri', async (original) => ({
  ...(await original<object>()),
  get isNative() {
    return world.native
  },
  get isDesktop() {
    return world.desktop
  },
  platform: () => world.os,
  invoke: (command: string) => {
    world.invoked.push(command)
    return new Promise(() => undefined)
  },
}))
vi.mock('../../crate/src/native', () => ({
  Channel: class {
    onmessage: unknown = null
  },
}))
vi.stubGlobal('localStorage', memoryStorage(world.stored))
const started = async () => ({ ...(await import('./engines.svelte')), ...(await import('./local.svelte')) })
let { canDictate, deviceHears, engines, showsDictateButton, whereTo, local } = await started()
const HERE = { fit: 'fits', model: { id: 'parakeet', name: 'Parakeet', bytes: 670_000_000 } } as const
const OPENAI = { id: 'p', kind: 'openai', name: 'OpenAI', model: '' } as const
const signedIn = { token: 'a token' }
const both = { ...signedIn, provider: OPENAI }
function computer(installed: boolean, pace: number | null = null) {
  Object.assign(world, { desktop: true, native: true })
  local.machine = { ...HERE, installed }
  local.pace = pace
}
beforeEach(async () => {
  Object.assign(world, { token: null, provider: null, native: false, os: '', phone: false, desktop: false })
  world.stored.clear()
  world.invoked.length = 0
  vi.resetModules()
  ;({ canDictate, deviceHears, engines, showsDictateButton, whereTo, local } = await started())
})
afterEach(() => {
  delete (globalThis as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition
})
test.each([
  [{}, []],
  [both, ['provider', 'account']],
  [{ phone: true }, ['device']],
])('with %j the roads offered are %j', (given, roads) => {
  Object.assign(world, given)
  expect(engines.offered()).toEqual(roads)
  expect(canDictate()).toBe(roads.length > 0)
})
test.each([
  [false, '', true],
  [true, 'macos', true],
  [true, 'windows', false],
  [true, 'linux', false],
])('the web’s recogniser, native %s on %j, has a service behind its name: %s', (native, os, hears) => {
  Object.assign(globalThis, { webkitSpeechRecognition: vi.fn() })
  Object.assign(world, { native, os })
  expect(deviceHears()).toBe(hears)
})
test('the button shows wherever a road is offered but in the Mac app, whose system dictates in any field', () => {
  expect(showsDictateButton()).toBe(false)
  Object.assign(world, { ...signedIn, native: true, os: 'windows' })
  expect(showsDictateButton()).toBe(true)
  world.os = 'macos'
  expect(canDictate()).toBe(true)
  expect(showsDictateButton()).toBe(false)
})
test('the road taken is the one chosen, kept for this device, and never another in its place', () => {
  Object.assign(world, both)
  expect(engines.now()).toBeNull()
  engines.choose('account')
  expect(engines.now()).toBe('account')
  expect(world.stored.get('orden:dictation-engine')).toBe('account')
  world.token = null
  expect(engines.now()).toBeNull()
})
test('this computer is asked about only on a desktop, and never downloads by being asked', async () => {
  engines.offered()
  await settle()
  expect(world.invoked).toEqual([])
  world.desktop = true
  engines.offered()
  await settle()
  expect(world.invoked).toEqual(['dictation_local'])
})
test('this computer and Auto are offered first where it can run the model, which is downloaded once chosen', async () => {
  Object.assign(world, signedIn)
  computer(false)
  expect(engines.offered()).toEqual(['auto', 'local', 'account'])
  engines.choose('account')
  await settle()
  expect(world.invoked).not.toContain('dictation_local_fetch')
  engines.choose('local')
  await vi.waitFor(() => expect(world.invoked).toContain('dictation_local_fetch'))
  expect(engines.now()).toBe('local')
  local.machine = { ...HERE, fit: 'cores', installed: false }
  expect(engines.offered()).toEqual(['account'])
  expect(engines.now()).toBeNull()
})
test.each([
  [both, false, null, 'provider'],
  [signedIn, false, null, 'account'],
  [{}, false, null, 'local'],
  [both, true, 0.08, 'local'],
  [signedIn, true, 0.6, 'account'],
])('Auto with %j, the model here %s at pace %s, takes %s', (given, installed, pace, road) => {
  Object.assign(world, given)
  computer(installed, pace)
  engines.choose('auto')
  expect(engines.now()).toBe(road)
})
test.each([
  ['http://localhost:8080', true, 'localhost'],
  ['http://127.0.0.1:9000/v1', true, '127.0.0.1'],
  ['https://api.groq.com/openai', false, 'api.groq.com'],
])('a provider at %s is on this machine: %s, and named %s', (baseUrl, here, host) => {
  expect(whereTo({ ...OPENAI, kind: 'compatible', baseUrl })).toEqual({ local: here, host })
  expect(whereTo(OPENAI)).toEqual({ local: false, host: 'OpenAI' })
})
