import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { settle } from '../../../../test/effects/settle'
import type { SignIn } from '../../accounts/src/api'

const server = vi.hoisted(() => ({ held: [] as { token: string; go: () => void }[], away: false }))
vi.mock('../../accounts/src/api', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../accounts/src/api')>()
  const later = <T>(token: string, value: T) =>
    new Promise<T>((done) => server.held.push({ token, go: () => done(value) }))
  return {
    api: {
      sessions: original.through((token) =>
        later(token, {
          sessions: [{ id: `s-${token}`, name: `Laptop of ${token}`, createdAt: 0, lastUsedAt: null, current: true }],
        }),
      ),
    },
    request: (_path: string, options: { token: SignIn }) =>
      original.through((token) =>
        server.away
          ? Promise.reject(new TypeError('offline'))
          : later(token, { email: `${token}@example.org`, second: `${token}-too@example.org` }),
      )(options.token),
  }
})
const { account } = await import('../../accounts/src/api')
const Security = (await import('./Security.svelte')).default
const Addresses = (await import('./Addresses.svelte')).default
let target: HTMLElement
let close: (() => void) | undefined
const as = (token: string) => {
  account.token = token
  account.user = { id: token, email: `${token}@example.org`, name: token }
  flushSync()
}
async function answer(token: string) {
  for (const one of server.held.filter((held) => held.token === token)) one.go()
  server.held = server.held.filter((held) => held.token !== token)
  await settle()
}
beforeEach(() => {
  server.held = []
  as('ada')
  target = document.createElement('div')
  document.body.append(target)
})
afterEach(() => {
  close?.()
  close = undefined
  target.remove()
})
function draw(shown: Record<string, unknown>) {
  close = () => void unmount(shown)
  flushSync()
}
const addresses = () => draw(mount(Addresses, { target, intro: false }))
test('a second address that could not be asked for says so, and Retry asks again', async () => {
  server.away = true
  addresses()
  await settle()
  expect(target.textContent).toContain('Could not load')
  server.away = false
  target.querySelector<HTMLButtonElement>('button[aria-label="Retry second email"]')?.click()
  flushSync()
  await answer('ada')
  expect(target.textContent).toContain('ada-too@example.org')
  expect(target.textContent).not.toContain('Could not load')
})
describe('another account signing in while Settings is open', () => {
  test('sees its own sessions, never the last account’s arriving late', async () => {
    draw(mount(Security, { target, intro: false, props: { tried: () => Promise.resolve() } }))
    as('bo')
    await answer('bo')
    await answer('ada')
    expect(target.textContent).toContain('Laptop of bo')
    expect(target.textContent).not.toContain('Laptop of ada')
  })
  test('sees its own second address, never the last account’s arriving late', async () => {
    addresses()
    as('bo')
    await answer('bo')
    await answer('ada')
    expect(target.textContent).toContain('bo-too@example.org')
    expect(target.textContent).not.toContain('ada-too@example.org')
  })
  test('starts without the address the last account was typing', async () => {
    addresses()
    await answer('ada')
    target.querySelector<HTMLButtonElement>('button[aria-label="Edit email"]')?.click()
    flushSync()
    await vi.waitFor(() => expect(document.querySelector('form.fields input')).not.toBeNull())
    as('bo')
    await vi.waitFor(() => expect(document.querySelector('form.fields input')).toBeNull())
  })
})
