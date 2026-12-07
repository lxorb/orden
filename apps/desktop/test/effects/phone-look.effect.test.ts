import { portProvided } from '@orden/contracts'
import { beforeEach, expect, test, vi } from 'vitest'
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
const timers: [unknown, unknown][] = []
const every = globalThis.setInterval
vi.stubGlobal('setInterval', (run: () => void, ms: number) => {
  timers.push([run, ms])
  return every(run, ms)
})
let asked = 0
const ROSE = {
  look: { theme: 'file:rose', scheme: 'dark', values: { '*': { accent: 'red' } }, css: ':root { --bg: #200 }' },
}
let held: Record<string, unknown> = ROSE
const sent: Record<string, unknown>[] = []
beforeEach(() => {
  held = ROSE
  sent.length = 0
  account.token = null
  account.user = null
  Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
})
vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
  if (new URL(url).pathname !== '/v1/settings') return Promise.resolve(new Response('{}', { status: 404 }))
  asked++
  if (init.method === 'PATCH' && typeof init.body === 'string') {
    const body = JSON.parse(init.body) as Record<string, unknown>
    sent.push(body)
    held = { ...held, ...body }
  }
  return Promise.resolve(new Response(JSON.stringify({ settings: held }), { status: 200 }))
})
async function until(done: () => boolean) {
  for (let turn = 0; turn < 100 && !done(); turn++) await settle()
}
const accent = () => document.documentElement.style.getPropertyValue('--accent')
const look = () => held.look as { theme: string; scheme: string; values: Record<string, Record<string, unknown>> }
async function followingTheAccount() {
  localStorage.clear()
  theme.init()
  expect(theme.kept.accent).toBe('green')
  account.token = 'session'
  account.user = { id: 'me', email: 'me@example.com', name: null }
  void followAccountLook()
  await until(() => theme.kept.accent === 'red')
  expect(theme.kept.accent).toBe('red')
}
test('Todo, Chat and Track wear the account’s look, send what they pick and carry its theme back untouched (lxorb/orden-issues#1886)', async () => {
  await followingTheAccount()
  expect(theme.scheme).toBe('dark')
  expect(accent()).toBe('#f2555a')
  theme.setScheme('light')
  await until(() => sent.length > 0)
  expect(look().scheme).toBe('light')
  expect(look().theme).toBe('file:rose')
  expect(look().values['*']?.accent).toBe('red')
  held = { look: { ...look(), values: { '*': { accent: 'blue' } } } }
  Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
  document.dispatchEvent(new Event('visibilitychange'))
  await until(() => theme.kept.accent === 'blue')
  expect(theme.kept.accent).toBe('blue')
  expect(accent()).toBe('#1b6ed3')
  expect(portProvided('theme.looks')).toBe(false)
  for (const id of ['glass', 'wallpaper']) {
    held = { look: { theme: id, scheme: 'dark', values: { '*': { accent: 'pink' }, glass: { tint: 40 } }, css: '' } }
    document.dispatchEvent(new Event('visibilitychange'))
    await until(() => theme.kept.id === id && theme.kept.accent === 'pink')
    expect(theme.kept).toEqual({ id, scheme: 'dark', accent: 'pink' })
    expect(accent()).toBe('#e56ba8')
    theme.setAccent('teal')
    await until(() => look().values['*']?.accent === 'teal')
    expect(look()).toMatchObject({
      theme: id,
      scheme: 'dark',
      values: { '*': { accent: 'teal' }, glass: { tint: 40 } },
    })
  }
})
test('Todo, Chat and Track follow a look changed elsewhere while they stay open, and ask nothing while hidden (lxorb/orden-issues#1995)', async () => {
  await followingTheAccount()
  const again = timers.filter(([, ms]) => ms === 30_000).map(([run]) => run)
  expect(again).toHaveLength(1)
  const look = again[0] as () => void
  held = { look: { theme: 'default', scheme: 'dark', values: { '*': { accent: 'yellow' } }, css: '' } }
  look()
  await until(() => theme.kept.accent === 'yellow')
  expect(theme.kept).toEqual({ id: 'default', scheme: 'dark', accent: 'yellow' })
  expect(accent()).toBe('#e5b23c')
  Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
  const before = asked
  held = { look: { theme: 'default', scheme: 'light', values: { '*': { accent: 'slate' } }, css: '' } }
  look()
  await settle()
  expect(asked).toBe(before)
  expect(theme.kept.accent).toBe('yellow')
  Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
  look()
  await until(() => theme.kept.accent === 'slate')
  expect(theme.kept).toEqual({ id: 'default', scheme: 'light', accent: 'slate' })
})
