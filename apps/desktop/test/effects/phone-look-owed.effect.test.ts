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
window.matchMedia = (query: string) =>
  ({
    matches: false,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }) as unknown as MediaQueryList
await warmCalls()
const ROSE = { theme: 'file:rose', scheme: 'dark', values: { '*': { accent: 'red' } }, css: ':root { --bg: #200 }' }
let held: Record<string, unknown> = { look: ROSE }
vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
  if (new URL(url).pathname !== '/v1/settings') return Promise.resolve(new Response('{}', { status: 404 }))
  if (init.method === 'PATCH' && typeof init.body === 'string')
    held = { ...held, ...(JSON.parse(init.body) as Record<string, unknown>) }
  return Promise.resolve(new Response(JSON.stringify({ settings: held }), { status: 200 }))
})
test('a pick owed since before a restart reaches the account without taking its theme away (lxorb/orden-issues#1886)', async () => {
  localStorage.clear()
  localStorage.setItem('orden:look-holder', 'me')
  localStorage.setItem('orden:look-owed', JSON.stringify({ who: 'me' }))
  localStorage.setItem('orden:settings-heard', JSON.stringify({ who: 'me', settings: { look: ROSE } }))
  localStorage.setItem('orden:theme-settings', JSON.stringify({ '*': { accent: 'blue' } }))
  account.token = 'session'
  account.user = { id: 'me', email: 'me@example.com', name: null }
  theme.init()
  expect(theme.kept.id).not.toBe('file:rose')
  void followAccountLook()
  const look = () => held.look as typeof ROSE
  for (let turn = 0; turn < 100 && look().values['*'].accent !== 'blue'; turn++) await settle()
  expect(look().values['*'].accent).toBe('blue')
  expect(look().theme).toBe('file:rose')
  expect(look().css).toBe(ROSE.css)
})
