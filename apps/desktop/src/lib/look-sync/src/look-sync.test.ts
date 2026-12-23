import type { Look } from '@orden/sync-core'
import { beforeEach, describe, expect, test } from 'vitest'
import { type AccountDouble, accountDouble } from '../../accounts/test/fakes'
import { LookSync } from './look-sync'
import { OwedMark } from './owed-mark'

const DARK_GLASS: Look = { theme: 'glass', scheme: 'dark', values: { '*': { accent: 'blue' } } }
const LIGHT_ROSE: Look = { theme: 'file:rose', scheme: 'light', values: {}, css: ':root{}' }
const CLASSIC: Look = { theme: 'default', scheme: 'system', values: {} }
const FIRST: Look = { theme: 'graphite', scheme: 'system', values: { '*': { accent: 'green' } } }
interface Server {
  settings: Map<string, Record<string, unknown>>
  devices: Set<Device>
  away: boolean
  held: Promise<void> | null
}
let server: Server
interface Device {
  account: AccountDouble
  sync: LookSync<string>
  worn: Look
  given: boolean
  firstFails: boolean
  pick(look: Look): void
  hear(): void
  settle(): Promise<void>
}
function userOf(token: string): string {
  return token.replace(/^token-/, '')
}
function device(
  start: Look,
  user: string | null = 'a',
  kept = new Map<string, unknown>(),
  account = accountDouble(user),
): Device {
  const pending: Promise<unknown>[] = []
  const track = <T>(work: Promise<T>): Promise<T> => {
    pending.push(work)
    return work
  }
  const one: Device = {
    account,
    worn: start,
    given: false,
    firstFails: false,
    sync: new LookSync({
      owing: new OwedMark('orden:look-owed', account, {
        read: (key) => kept.get(key) ?? null,
        write: (key, value) => void kept.set(key, value),
        drop: (key) => void kept.delete(key),
      }),
      me: () => account.token,
      who: () => account.user?.id ?? null,
      holder: {
        read: () => {
          const held = kept.get('orden:look-holder')
          return typeof held === 'string' ? held : null
        },
        write: (who) => void kept.set('orden:look-holder', who),
      },
      given: () => one.given,
      wearFirst: () => {
        if (one.firstFails) return Promise.reject(new Error('not worn'))
        one.worn = FIRST
        one.given = true
        return Promise.resolve()
      },
      look: () => one.worn,
      wear: (look) => {
        if (JSON.stringify(look) !== JSON.stringify(one.worn)) one.given = false
        one.worn = look
        return Promise.resolve()
      },
      read: async (token) => {
        await server.held
        if (server.away) throw new Error('offline')
        return { ...server.settings.get(userOf(token)) }
      },
      save: async (token, look) => {
        if (server.away) throw new Error('offline')
        const who = userOf(token)
        server.settings.set(who, { ...server.settings.get(who), look })
        for (const other of server.devices) {
          if (other.account.token === token) other.hear()
        }
      },
    }),
    pick: (look) => {
      one.worn = look
      one.given = false
      one.sync.picked()
    },
    hear: () => {
      const token = account.token
      if (token) void track(one.sync.adopt(token))
    },
    settle: async () => {
      while (pending.length) await pending.shift()
    },
  }
  account.forgetWithSession(() => one.sync.forget())
  server.devices.add(one)
  return one
}
function unpicked(): Device {
  const one = device(FIRST)
  one.given = true
  return one
}
function signIn(one: Device): Promise<void> {
  const token = one.account.token
  return token ? one.sync.adopt(token) : Promise.resolve()
}
async function settled(...devices: Device[]) {
  await new Promise((resolve) => setTimeout(resolve, 0))
  for (const one of devices) await one.settle()
}
beforeEach(() => {
  server = { settings: new Map(), devices: new Set(), away: false, held: null }
})
describe('a theme that follows the account', () => {
  test('picked on one device is worn on the other', async () => {
    const laptop = device(CLASSIC)
    const phone = device(CLASSIC)
    await signIn(laptop)
    await signIn(phone)
    laptop.pick(DARK_GLASS)
    await settled(laptop, phone)
    expect(phone.worn).toEqual(DARK_GLASS)
    expect(server.settings.get('a')?.look).toEqual(DARK_GLASS)
  })
  test('takes the account’s theme the first time a device syncs', async () => {
    server.settings.set('a', { look: DARK_GLASS })
    const fresh = device(LIGHT_ROSE)
    await signIn(fresh)
    expect(fresh.worn).toEqual(DARK_GLASS)
    expect(server.settings.get('a')?.look).toEqual(DARK_GLASS)
  })
  test('gives the account this device’s theme when the account has none yet', async () => {
    server.settings.set('a', { ligatures: true })
    const first = device(LIGHT_ROSE)
    await signIn(first)
    expect(first.worn).toEqual(LIGHT_ROSE)
    expect(server.settings.get('a')).toEqual({ ligatures: true, look: LIGHT_ROSE })
  })
  test('reads an account an older build wrote, with settings it does not know', async () => {
    server.settings.set('a', { look: { ...DARK_GLASS, someday: 1 }, vim: true })
    const one = device(CLASSIC)
    await signIn(one)
    expect(one.worn).toEqual(DARK_GLASS)
  })
  test('keeps a theme picked while signed out on this device only', async () => {
    server.settings.set('a', { look: DARK_GLASS })
    const one = device(CLASSIC, null)
    one.pick(LIGHT_ROSE)
    one.account.signInAs('a')
    await signIn(one)
    expect(one.worn).toEqual(DARK_GLASS)
    expect(server.settings.get('a')?.look).toEqual(DARK_GLASS)
  })
  test('keeps the last theme on the device after signing out', async () => {
    server.settings.set('a', { look: DARK_GLASS })
    const one = device(CLASSIC)
    await signIn(one)
    one.account.signOut()
    expect(one.worn).toEqual(DARK_GLASS)
    one.pick(LIGHT_ROSE)
    expect(server.settings.get('a')?.look).toEqual(DARK_GLASS)
  })
  test('sends a pick that could not be sent before reading the account again', async () => {
    const laptop = device(CLASSIC)
    await signIn(laptop)
    server.away = true
    laptop.pick(DARK_GLASS)
    await settled(laptop)
    server.away = false
    await signIn(laptop)
    expect(laptop.worn).toEqual(DARK_GLASS)
    expect(server.settings.get('a')?.look).toEqual(DARK_GLASS)
  })
  test('never carries a pick owed to one account into the next', async () => {
    server.settings.set('b', { look: CLASSIC })
    const one = device(CLASSIC)
    await signIn(one)
    server.away = true
    one.pick(DARK_GLASS)
    await settled(one)
    server.away = false
    one.account.signInAs('b')
    await signIn(one)
    expect(server.settings.get('b')?.look).toEqual(CLASSIC)
    expect(server.settings.get('a')?.look).toEqual(CLASSIC)
    expect(one.worn).toEqual(CLASSIC)
  })
  test('is the account’s own: the next account on the device starts on the first look, given and not picked, and the first gets its own back', async () => {
    const one = device(CLASSIC)
    await signIn(one)
    one.pick(DARK_GLASS)
    await settled(one)
    expect(server.settings.get('a')?.look).toEqual(DARK_GLASS)
    one.account.signOut()
    one.account.signInAs('b')
    await signIn(one)
    expect(one.worn).toEqual(FIRST)
    expect(one.given).toBe(true)
    expect(server.settings.get('b')?.look).toBeUndefined()
    one.account.signOut()
    one.account.signInAs('a')
    await signIn(one)
    expect(one.worn).toEqual(DARK_GLASS)
    expect(server.settings.get('a')?.look).toEqual(DARK_GLASS)
  })
  test('never gives the next account the last one’s look when the first look could not be put on', async () => {
    const one = device(CLASSIC)
    await signIn(one)
    one.pick(DARK_GLASS)
    await settled(one)
    one.account.signOut()
    one.account.signInAs('b')
    one.firstFails = true
    await expect(signIn(one)).rejects.toThrow()
    one.firstFails = false
    await signIn(one)
    expect(one.worn).toEqual(FIRST)
    expect(server.settings.get('b')?.look).toBeUndefined()
  })
  test('keeps what a device wore before its first account ever signed in', async () => {
    const one = device(LIGHT_ROSE, null)
    one.account.signInAs('a')
    await signIn(one)
    expect(one.worn).toEqual(LIGHT_ROSE)
    expect(server.settings.get('a')?.look).toEqual(LIGHT_ROSE)
  })
  test('never wears what one account answered after switching to another', async () => {
    server.settings.set('a', { look: DARK_GLASS })
    server.settings.set('b', { look: LIGHT_ROSE })
    const one = device(CLASSIC)
    let free: () => void = () => undefined
    server.held = new Promise((resolve) => (free = resolve))
    const reading = signIn(one)
    one.account.signInAs('b')
    const next = signIn(one)
    free()
    await Promise.all([reading, next])
    expect(one.worn).toEqual(LIGHT_ROSE)
  })
  test('a pick made while the account is being read wins over the answer', async () => {
    server.settings.set('a', { look: DARK_GLASS })
    const one = device(CLASSIC)
    let free: () => void = () => undefined
    server.held = new Promise((resolve) => (free = resolve))
    const reading = signIn(one)
    server.held = null
    one.pick(LIGHT_ROSE)
    free()
    await reading
    await settled(one)
    expect(one.worn).toEqual(LIGHT_ROSE)
    expect(server.settings.get('a')?.look).toEqual(LIGHT_ROSE)
  })
})
describe('a theme picked while the account could not hear it', () => {
  test('outlives a relaunch and wins over the account’s older one', async () => {
    server.settings.set('a', { look: CLASSIC })
    const kept = new Map<string, unknown>()
    const first = device(CLASSIC, 'a', kept)
    await signIn(first)
    server.away = true
    first.pick(DARK_GLASS)
    await settled(first)
    server.away = false
    const again = device(DARK_GLASS, 'a', kept)
    await signIn(again)
    expect(again.worn).toEqual(DARK_GLASS)
    expect(server.settings.get('a')?.look).toEqual(DARK_GLASS)
  })
  test('outlives a session that ended, and reaches the account it was picked on (lxorb/orden-issues#2526)', async () => {
    server.settings.set('a', { look: CLASSIC })
    const one = device(CLASSIC)
    await signIn(one)
    server.away = true
    one.pick(DARK_GLASS)
    await settled(one)
    one.account.signOut(false, false)
    server.away = false
    one.account.signInAs('a')
    await signIn(one)
    expect(server.settings.get('a')?.look).toEqual(DARK_GLASS)
  })
  test('picked before the account is known is not undone once it is', async () => {
    server.settings.set('a', { look: CLASSIC })
    const account = accountDouble('a')
    const known = account.user
    account.user = null
    const one = device(CLASSIC, 'a', new Map(), account)
    one.pick(DARK_GLASS)
    account.user = known
    await signIn(one)
    expect(one.worn).toEqual(DARK_GLASS)
    expect(server.settings.get('a')?.look).toEqual(DARK_GLASS)
  })
})
describe('a look nobody picked', () => {
  test('stays off an account that holds none, so the device keeps following the first look', async () => {
    const one = unpicked()
    await signIn(one)
    expect(server.settings.get('a')?.look).toBeUndefined()
    expect(one.given).toBe(true)
  })
  test('goes to the account once someone picks, made before the account was there or after', async () => {
    const before = device(FIRST, null)
    before.pick({ ...FIRST, scheme: 'dark' })
    before.account.signInAs('a')
    await signIn(before)
    expect(server.settings.get('a')?.look).toEqual({ ...FIRST, scheme: 'dark' })
    server.settings.clear()
    const after = unpicked()
    await signIn(after)
    after.pick(FIRST)
    await settled(after)
    expect(server.settings.get('a')?.look).toEqual(FIRST)
  })
  test('on two devices: the account stays empty while neither picks, and takes the pick of the one that does', async () => {
    const laptop = unpicked()
    const phone = unpicked()
    await signIn(laptop)
    await signIn(phone)
    expect(server.settings.get('a')?.look).toBeUndefined()
    phone.pick(LIGHT_ROSE)
    await settled(laptop, phone)
    expect(server.settings.get('a')?.look).toEqual(LIGHT_ROSE)
    expect(laptop.worn).toEqual(LIGHT_ROSE)
    await signIn(laptop)
    expect(laptop.worn).toEqual(LIGHT_ROSE)
  })
})
