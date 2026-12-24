import type { Look } from '@orden/sync-core'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/storage'
import { LookSync } from './look-sync'

const DARK_GLASS: Look = { theme: 'glass', scheme: 'dark', values: { '*': { accent: 'blue' } } }
const LIGHT_ROSE: Look = { theme: 'file:rose', scheme: 'light', values: {}, css: ':root{}' }
const CLASSIC: Look = { theme: 'default', scheme: 'system', values: {} }
const FIRST: Look = { theme: 'graphite', scheme: 'system', values: { '*': { accent: 'green' } } }
const SETTINGS = 'orden:account-settings'
const kept = new Map<string, string>()
const server = {
  settings: {} as Record<string, Record<string, unknown>>,
  away: false,
  asked: 0,
  held: null as Promise<void> | null,
}
vi.stubGlobal('localStorage', memoryStorage(kept))
vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
  const who = (init.headers as Record<string, string> | undefined)?.authorization?.replace('Bearer ', '') ?? ''
  if (url.endsWith('/v1/me')) return new Response('{"error":"sign in first"}', { status: 401 })
  if (!url.endsWith('/v1/settings')) throw new TypeError('offline')
  server.asked++
  if (server.away) throw new TypeError('offline')
  const settings = (server.settings[who] ??= {})
  if (typeof init.body === 'string') Object.assign(settings, JSON.parse(init.body))
  else await server.held
  return new Response(JSON.stringify({ settings }))
})
const { carryKeys } = await import('../../platform/src/former-keys')
const { account, AccountOwed, api } = await import('../../accounts/src/api')
const asked = () => vi.waitFor(() => expect(server.asked).toBe(1))
function device(start: Look, given = false) {
  const one = {
    worn: start,
    given,
    firstFails: false,
    pick: (look: Look) => {
      one.worn = look
      one.given = false
      sync.picked()
    },
    pickOffline: async (look: Look) => {
      Object.assign(server, { away: true, asked: 0 })
      one.pick(look)
      await asked()
      server.away = false
    },
    hear: () => sync.adopt(account.me!),
  }
  const sync = new LookSync({
    owed: (taken) => new AccountOwed('look', ['look'], taken),
    who: () => account.user?.id ?? null,
    given: () => one.given,
    wearFirst: () => {
      if (one.firstFails) return Promise.reject(new Error('not worn'))
      Object.assign(one, { worn: FIRST, given: true })
      return Promise.resolve()
    },
    look: () => one.worn,
    wear: (look) => {
      if (JSON.stringify(look) !== JSON.stringify(one.worn)) one.given = false
      one.worn = look
      return Promise.resolve()
    },
    read: async (me) => (await api.settings(me)).settings,
  })
  return one
}
const known = (id: string) => ({ id, email: `${id}@example.org`, name: id })
async function signIn(id: string) {
  if (account.token) await account.signOut()
  account.token = id
  account.user = known(id)
}
const sent = () => vi.waitFor(() => expect(JSON.parse(kept.get(SETTINGS) ?? '{}')).not.toHaveProperty('owed.look'))
const lookOf = (who: string) => server.settings[who]?.look
beforeEach(async () => {
  Object.assign(server, { settings: {}, away: false, asked: 0, held: null })
  if (account.token) await account.signOut()
  kept.clear()
  await account.restore()
  await signIn('a')
})
describe('a theme that follows the account', () => {
  test('goes to the account once picked, and one picked elsewhere is worn here', async () => {
    const one = device(CLASSIC)
    await one.hear()
    one.pick(DARK_GLASS)
    await sent()
    expect(lookOf('a')).toEqual(DARK_GLASS)
    server.settings.a = { look: LIGHT_ROSE }
    await one.hear()
    expect(one.worn).toEqual(LIGHT_ROSE)
  })
  test('a scheme picked here is answered with the theme picked elsewhere meanwhile, which the next pick here keeps', async () => {
    server.settings.a = { look: CLASSIC }
    const one = device(CLASSIC)
    await one.hear()
    server.settings.a = { look: { ...CLASSIC, theme: 'glass' } }
    one.pick({ ...CLASSIC, scheme: 'dark' })
    await vi.waitFor(() => expect(one.worn).toEqual({ ...CLASSIC, theme: 'glass', scheme: 'dark' }))
    one.pick({ ...one.worn, scheme: 'light' })
    await sent()
    expect(lookOf('a')).toEqual({ ...CLASSIC, theme: 'glass', scheme: 'light' })
  })
  test('takes the account’s theme the first time a device syncs', async () => {
    server.settings.a = { look: DARK_GLASS }
    const fresh = device(LIGHT_ROSE)
    await fresh.hear()
    expect(fresh.worn).toEqual(DARK_GLASS)
    expect(lookOf('a')).toEqual(DARK_GLASS)
  })
  test('gives the account what this device wore before anyone signed in when the account has none yet', async () => {
    server.settings.a = { ligatures: true }
    const first = device(LIGHT_ROSE)
    await first.hear()
    await sent()
    expect(first.worn).toEqual(LIGHT_ROSE)
    expect(server.settings.a).toEqual({ ligatures: true, look: LIGHT_ROSE })
  })
  test('reads an account an older build wrote, with settings it does not know', async () => {
    server.settings.a = { look: { ...DARK_GLASS, someday: 1 }, vim: true }
    const one = device(CLASSIC)
    await one.hear()
    expect(one.worn).toEqual(DARK_GLASS)
  })
  test.each([null, 'a'])('picked offline in v0.23.4, which kept only whose it was (%s), is sent', async (who) => {
    server.settings.a = { look: LIGHT_ROSE }
    kept.set('orden:look-holder', 'a')
    kept.set('orden:settings-heard', JSON.stringify({ who: 'a', settings: { look: LIGHT_ROSE } }))
    kept.set('orden:look-owed', JSON.stringify({ who }))
    carryKeys(localStorage)
    const updated = device(DARK_GLASS)
    await updated.hear()
    await sent()
    expect([updated.worn, lookOf('a')]).toMatchObject([DARK_GLASS, DARK_GLASS])
  })
  test('is the account’s own: the next account on the device starts on the first look, given and not picked, and the first gets its own back', async () => {
    const one = device(CLASSIC)
    await one.hear()
    one.pick(DARK_GLASS)
    await sent()
    await signIn('b')
    await one.hear()
    expect(one).toMatchObject({ worn: FIRST, given: true })
    expect(lookOf('b')).toBeUndefined()
    await signIn('a')
    await one.hear()
    expect(one.worn).toEqual(DARK_GLASS)
    expect(lookOf('a')).toEqual(DARK_GLASS)
  })
  test('never gives the next account the last one’s look when the first look could not be put on', async () => {
    const one = device(CLASSIC)
    await one.hear()
    one.pick(DARK_GLASS)
    await sent()
    await signIn('b')
    one.firstFails = true
    await expect(one.hear()).rejects.toThrow()
    one.firstFails = false
    await one.hear()
    expect(one.worn).toEqual(FIRST)
    expect(lookOf('b')).toBeUndefined()
  })
  test('never wears what one account answered after switching to another', async () => {
    server.settings = { a: { look: DARK_GLASS }, b: { look: LIGHT_ROSE } }
    const one = device(CLASSIC)
    let free: () => void = () => undefined
    server.held = new Promise((resolve) => (free = resolve))
    const reading = one.hear()
    await asked()
    await signIn('b')
    const next = one.hear()
    free()
    await Promise.all([reading, next])
    expect(one.worn).toEqual(LIGHT_ROSE)
  })
  test('a pick made while the account is being read wins over the answer', async () => {
    server.settings.a = { look: DARK_GLASS }
    const one = device(CLASSIC)
    let free: () => void = () => undefined
    server.held = new Promise((resolve) => (free = resolve))
    const reading = one.hear()
    await asked()
    server.held = null
    one.pick(LIGHT_ROSE)
    free()
    await reading
    await sent()
    expect(one.worn).toEqual(LIGHT_ROSE)
    expect(lookOf('a')).toEqual(LIGHT_ROSE)
  })
})
describe('a theme picked while the account could not hear it', () => {
  test('outlives a relaunch and wins over the account’s older one', async () => {
    server.settings.a = { look: CLASSIC }
    const one = device(CLASSIC)
    await one.hear()
    await one.pickOffline(DARK_GLASS)
    const again = device(DARK_GLASS)
    await again.hear()
    expect(again.worn).toEqual(DARK_GLASS)
    expect(lookOf('a')).toEqual(DARK_GLASS)
  })
  test('outlives a session that ended by itself and another account’s own pick on the device, and reaches only the account it was picked on (lxorb/orden-issues#2526, #2607)', async () => {
    server.settings = { a: { look: CLASSIC }, b: { look: CLASSIC } }
    const one = device(CLASSIC)
    await one.hear()
    await one.pickOffline(DARK_GLASS)
    await account.recheck()
    expect(account.token).toBeNull()
    await signIn('b')
    await one.hear()
    expect(one.worn).toEqual(CLASSIC)
    await one.pickOffline(LIGHT_ROSE)
    await one.hear()
    expect(server.settings).toEqual({ a: { look: CLASSIC }, b: { look: LIGHT_ROSE } })
    await signIn('a')
    await one.hear()
    expect(one.worn).toEqual(DARK_GLASS)
    expect(server.settings).toEqual({ a: { look: DARK_GLASS }, b: { look: LIGHT_ROSE } })
  })
  test('picked before the account is known is not undone once it is', async () => {
    server.settings.a = { look: CLASSIC }
    account.user = null
    const one = device(CLASSIC)
    one.pick(DARK_GLASS)
    account.user = known('a')
    await one.hear()
    expect(one.worn).toEqual(DARK_GLASS)
    expect(lookOf('a')).toEqual(DARK_GLASS)
  })
  test('while signed out stays on the device', async () => {
    server.settings.a = { look: DARK_GLASS }
    const one = device(CLASSIC)
    await one.hear()
    await account.signOut()
    expect(one.worn).toEqual(DARK_GLASS)
    one.pick(LIGHT_ROSE)
    await signIn('a')
    await one.hear()
    expect(one.worn).toEqual(DARK_GLASS)
    expect(lookOf('a')).toEqual(DARK_GLASS)
  })
})
describe('a look nobody picked', () => {
  test('stays off an account that holds none, so the device keeps following the first look, until someone picks', async () => {
    const one = device(FIRST, true)
    await one.hear()
    await one.hear()
    expect(lookOf('a')).toBeUndefined()
    expect(one.given).toBe(true)
    one.pick(FIRST)
    await sent()
    expect(lookOf('a')).toEqual(FIRST)
  })
})
