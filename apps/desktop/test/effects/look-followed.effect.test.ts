import { expect, test, vi } from 'vitest'
import { account } from '../../src/lib/accounts/src/account.svelte'
import { warmCalls } from '../../src/lib/accounts/src/client'
import { followAccountLook } from '../../src/lib/look-sync/src/api'
import { theme } from '../../src/lib/theme/src/api'
import { settle } from './settle'

vi.mock('../../src/lib/platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/lib/platform/src/tauri')>()),
  isDesktop: false,
  isNative: false,
  invoke: (command: string) =>
    Promise.resolve(command === 'list_themes' ? [] : command === 'read_custom_css' ? '' : undefined),
}))
interface Look {
  theme: string
  scheme: string
  values: Record<string, Record<string, unknown>>
  css: string
}
const wearing = (id: string, accent: string): { look: Look } => ({
  look: { theme: id, scheme: 'dark', values: { '*': { accent }, glass: { tint: 40 } }, css: ':root { --bg: #200 }' },
})
let held = wearing('file:rose', 'red')
let asked = 0
vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
  if (new URL(url).pathname !== '/v1/settings') return Promise.resolve(new Response('{}', { status: 404 }))
  asked++
  if (init.method === 'PATCH') held = { ...held, ...(JSON.parse(init.body as string) as typeof held) }
  return Promise.resolve(new Response(JSON.stringify({ settings: held })))
})
vi.stubGlobal('matchMedia', () => ({
  matches: false,
  addEventListener: () => undefined,
  removeEventListener: () => undefined,
}))
function seen(state: string) {
  Object.defineProperty(document, 'visibilityState', { value: state, configurable: true })
  document.dispatchEvent(new Event('visibilitychange'))
}
test('the phone apps wear the look of the account, and send a pick back with the rest of it untouched', async () => {
  await warmCalls()
  theme.init()
  account.token = 'session'
  account.user = { id: 'me', email: 'me@example.com', name: null }
  void followAccountLook()
  await vi.waitFor(() => expect(theme.kept.accent).toBe('red'))
  expect(theme.scheme).toBe('dark')
  theme.setScheme('light')
  await vi.waitFor(() => expect(held.look.scheme).toBe('light'))
  expect(held.look).toEqual({ ...wearing('file:rose', 'red').look, scheme: 'light' })
  held = wearing('glass', 'pink')
  const before = asked
  seen('hidden')
  await settle()
  expect(asked).toBe(before)
  seen('visible')
  await vi.waitFor(() => expect(theme.kept).toEqual({ id: 'glass', scheme: 'dark', accent: 'pink' }))
  theme.setAccent('teal')
  await vi.waitFor(() => expect(held.look.values['*']?.accent).toBe('teal'))
  expect(held.look).toEqual(wearing('glass', 'teal').look)
})
