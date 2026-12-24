import { expect, test } from 'vitest'
import { carryKeys } from './former-keys'
import { recentLog } from './log'

class Held implements Storage {
  items = new Map<string, string>()
  full = false
  get length(): number {
    return this.items.size
  }
  key(at: number): string | null {
    return [...this.items.keys()][at] ?? null
  }
  getItem(key: string): string | null {
    return this.items.get(key) ?? null
  }
  setItem(key: string, value: string): void {
    if (this.full) throw new DOMException('full', 'QuotaExceededError')
    this.items.set(key, value)
  }
  removeItem(key: string): void {
    this.items.delete(key)
  }
  clear(): void {
    this.items.clear()
  }
}
test('a key named with a dot after the old name is carried too, and a word that only starts like it is left', () => {
  const held = new Held()
  held.setItem('nib.chat-hush', '{}')
  held.setItem('nib.tray', 'menu')
  held.setItem('nibble:x', 'kept')
  carryKeys(held)
  expect(Object.fromEntries(held.items)).toEqual({
    'nibble:x': 'kept',
    'orden.chat-hush': '{}',
    'orden.tray': 'menu',
  })
})
test('a value already kept under the new name is never written over', () => {
  const held = new Held()
  held.setItem('orden:theme-scheme', 'light')
  held.setItem('nib:theme-scheme', 'dark')
  carryKeys(held)
  expect(Object.fromEntries(held.items)).toEqual({ 'orden:theme-scheme': 'light' })
})
test('a value the storage has no room to copy stays where it was, to move on a later run', () => {
  const held = new Held()
  held.setItem('nib:workspace', 'big')
  held.full = true
  carryKeys(held)
  expect(Object.fromEntries(held.items)).toEqual({ 'nib:workspace': 'big' })
  expect(recentLog().at(-1)).toContain(':workspace')
  held.full = false
  carryKeys(held)
  expect(Object.fromEntries(held.items)).toEqual({ 'orden:workspace': 'big' })
})
test('a language chosen when Orden spoke more than English is let go', () => {
  const held = new Held()
  held.setItem('orden:language', 'de')
  held.setItem('orden:theme', 'dark')
  carryKeys(held)
  expect(Object.fromEntries(held.items)).toEqual({ 'orden:theme': 'dark' })
})
test('a value the storage drops on the way is not taken for carried, and the old key stays', () => {
  class Dropping extends Held {
    override setItem(): void {
      return
    }
  }
  const held = new Dropping()
  held.items.set('nib:workspace', 'big')
  carryKeys(held)
  expect([...held.items.values()]).toEqual(['big'])
  expect(held.items.has('orden:workspace')).toBe(false)
  expect(recentLog().at(-1)).toContain(':workspace')
})
const SETTINGS: Record<string, string> = {
  'orden:settings-heard': '{"who":"a","settings":{"vim":true}}',
  'orden:look-holder': 'a',
  'orden:look-owed': '{"who":null}',
  'orden:modes-owed': '{"owed":{"b":{"patch":{"vim":true},"base":{}}}}',
  'orden:modes-owed:holder': 'b',
  'orden:kinds-owed': '{"who":"a","patch":{"developer":true},"base":{}}',
  'orden:archived-spaces-owed': 'true',
}
const JOINED = {
  heard: { who: 'a', settings: { vim: true } },
  holder: { look: 'a', modes: 'b' },
  owed: {
    look: { '': { who: null } },
    modes: { b: { patch: { vim: true }, base: {} } },
    kinds: { a: { who: 'a', patch: { developer: true }, base: {} } },
    'archived-spaces': { '': true },
  },
}
const settingsIn = (held: Held) => JSON.parse(held.getItem('orden:account-settings') ?? 'null') as unknown
test('what the account said, whose it is and what is owed to it become one record, wherever a cut fell before', () => {
  for (let cut = 0; cut <= Object.keys(SETTINGS).length; cut++) {
    const held = new Held()
    for (const [key, value] of Object.entries(SETTINGS)) held.setItem(key, value)
    let left = cut
    held.removeItem = (key) => {
      if (left-- <= 0) throw new Error('cut')
      held.items.delete(key)
    }
    try {
      carryKeys(held)
    } catch {
      held.removeItem = (key) => void held.items.delete(key)
      carryKeys(held)
    }
    expect([...held.items.keys()]).toEqual(['orden:account-settings'])
    expect(settingsIn(held)).toEqual(JOINED)
  }
})
test('what an older Orden kept after the record was made is the newer, and what it did not touch stays', () => {
  const held = new Held()
  held.setItem('orden:account-settings', JSON.stringify(JOINED))
  held.setItem('orden:modes-owed:holder', 'c')
  carryKeys(held)
  expect(settingsIn(held)).toEqual({ ...JOINED, holder: { look: 'a', modes: 'c' } })
})
test('old settings stay where they are while the storage has no room for the record', () => {
  const held = new Held()
  held.setItem('orden:look-holder', 'a')
  held.full = true
  carryKeys(held)
  expect(Object.fromEntries(held.items)).toEqual({ 'orden:look-holder': 'a' })
})
test('usage data becomes one record', () => {
  const held = new Held()
  held.setItem('orden:usage-help', 'true')
  held.setItem('orden:usage-install', '"f0"')
  held.setItem('orden:usage-days', '{}')
  held.setItem('orden:usage-queue', '[]')
  held.setItem('orden:usage-pinged', '"2026-01-15"')
  carryKeys(held)
  expect([...held.items]).toEqual([
    ['orden:usage-help', 'true'],
    ['orden:usage', '{"install":"f0","days":{},"queue":[],"pinged":"2026-01-15"}'],
  ])
})
