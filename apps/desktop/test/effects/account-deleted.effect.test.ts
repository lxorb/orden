import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import DeleteAccount from '../../src/lib/accounts-ui/src/DeleteAccount.svelte'
import { leavingNow } from '../../src/lib/accounts/src/api'
import { account } from '../../src/lib/accounts/src/account.svelte'
import { warmCalls } from '../../src/lib/accounts/src/client'
import type { RemoteSpace } from '../../src/lib/accounts/src/routes'
import { settle } from './settle'

await warmCalls()
const DAY = Date.now() + 30 * 24 * 60 * 60 * 1000
const CODE = 'POST /v1/account/delete/code'
const VERIFY = 'POST /v1/account/delete/verify'
const GO = 'DELETE /v1/account'
const LEFT = 'POST /v1/account/left'
const OUT = 'POST /v1/auth/signout/#'
type Answer = (body: Record<string, unknown> | null) => [number, unknown]
const FLOW: Record<string, Answer> = {
  [CODE]: () => [200, { resendIn: 30, keptDays: 30 }],
  [VERIFY]: (body) => (body?.code === '123456' ? [200, { ticket: 'earned' }] : [400, { error: 'that code is wrong' }]),
  [GO]: (body) => (body?.ticket === 'earned' ? [200, { ok: true, deleteAfter: DAY }] : [400, { error: 'start again' }]),
  [OUT]: () => [200, { ok: true }],
}
const SESSION_GONE: Record<string, Answer> = {
  ...FLOW,
  [GO]: () => [401, { error: 'sign in first' }],
  'GET /v1/me': () => [401, { error: 'sign in first' }],
}
let host: HTMLElement
let shown: ReturnType<typeof mount>
let asked: { route: string; body: unknown; token: string | null }[]
let ended: number
beforeEach(() => {
  asked = []
  ended = 0
  account.token = 'session'
  account.user = { id: 'me', email: 'me@example.com', name: null }
  host = document.body.appendChild(document.createElement('div'))
})
afterEach(() => {
  void unmount(shown)
  host.remove()
  Object.assign(account, { token: null, user: null, spaces: [] })
  account.form.close()
  localStorage.removeItem('orden:leaving')
  vi.unstubAllGlobals()
})
async function open(routes: Record<string, Answer>) {
  vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
    const route = `${init.method ?? 'GET'} ${new URL(url).pathname}`.replace(/[a-f0-9]{64}$/, '#')
    const body = typeof init.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : null
    asked.push({ route, body, token: (init.headers as Record<string, string> | undefined)?.authorization ?? null })
    const [status, json] = routes[route]?.(body) ?? [404, { error: 'no such route' }]
    return Promise.resolve(new Response(JSON.stringify(json), { status }))
  })
  shown = mount(DeleteAccount, { target: host, props: { onend: () => (ended += 1) } })
  await settle()
}
async function code(value: string) {
  const field = host.querySelector<HTMLInputElement>('input[aria-label="Code"]')!
  field.value = value
  field.dispatchEvent(new Event('input', { bubbles: true }))
  flushSync()
  host.querySelector('form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  await settle()
}
async function press(words: string) {
  const button = [...host.querySelectorAll('button')].find((one) => one.textContent.trim() === words)
  if (!button) throw new Error(`no button ${words}`)
  button.click()
  await settle()
  await settle()
}
const routes = () => asked.map((one) => one.route)
test('a wrong code and a Cancel delete nothing', async () => {
  await open(FLOW)
  await code('111111')
  expect(host.textContent).toContain('that code is wrong')
  await press('Cancel')
  expect(ended).toBe(1)
  expect(routes()).toEqual([CODE, VERIFY])
  expect(account.user?.id).toBe('me')
})
test('the code, then the last question naming what others lose, then deleted and signed out', async () => {
  const space = (name: string, role: string, shared: boolean) =>
    ({ id: name, name, role, shared }) as unknown as RemoteSpace
  account.spaces = [space('Plans', 'owner', true), space('Diary', 'owner', false), space('Theirs', 'write', true)]
  await open(FLOW)
  await code('123456')
  expect(routes()).toEqual([CODE, VERIFY])
  expect(host.textContent).toContain('Your account is deleted in 30 days')
  expect(host.textContent).toContain('Plans')
  expect(host.textContent).not.toMatch(/Diary|Theirs/)
  await press('Delete in 30 days')
  await vi.waitFor(() => expect(routes()).toEqual([CODE, VERIFY, GO, OUT]))
  expect(asked[2]?.body).toEqual({ ticket: 'earned' })
  expect([account.user, account.token, account.syncable, ended]).toEqual([null, null, false, 1])
  expect(leavingNow()).toEqual({ email: 'me@example.com', on: DAY })
})
test.each([
  ['the delete happened', () => [200, { gone: true, deleteAfter: DAY }], null, true],
  [
    'the session ended elsewhere',
    () => [200, { gone: false }],
    'Signed out elsewhere; the account was not deleted. Sign in again to delete it.',
    false,
  ],
  [
    'the server cannot say',
    () => [404, {}],
    'Signed out; sign in again to see whether the account is still there.',
    false,
  ],
] as [string, Answer, string | null, boolean][])(
  'an answer lost where %s is told as that',
  async (_, left, said, gone) => {
    await open({ ...SESSION_GONE, [LEFT]: left })
    await code('123456')
    await press('Delete in 30 days')
    expect(asked.find((one) => one.route === LEFT)).toEqual({ route: LEFT, body: { ticket: 'earned' }, token: null })
    expect(account.user).toBeNull()
    expect(account.form.error).toBe(said)
    expect(leavingNow() !== null).toBe(gone)
    expect(ended).toBe(1)
  },
)
