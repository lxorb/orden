import { expect, test } from 'vitest'
import { carryKeys, formerKeysGone } from './former-keys'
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
    'orden:former-keys-left': '',
    'orden.chat-hush': '{}',
    'orden.tray': 'menu',
  })
})
test('a value already kept under the new name is never written over', () => {
  const held = new Held()
  held.setItem('orden:theme-scheme', 'light')
  held.setItem('nib:theme-scheme', 'dark')
  carryKeys(held)
  expect(Object.fromEntries(held.items)).toEqual({ 'orden:former-keys-left': '', 'orden:theme-scheme': 'light' })
})
test('what an older Orden held of a space at its last sign-out is taken from it, and what it says later is not', () => {
  const held = new Held()
  held.setItem('orden:mirrors', 'then')
  carryKeys(held)
  expect(Object.fromEntries(held.items)).toEqual({ 'orden:former-keys-left': '', 'orden:left-record': 'then' })
  held.setItem('orden:mirrors', 'by the older one since')
  carryKeys(held)
  expect(Object.fromEntries(held.items)).toEqual({ 'orden:former-keys-left': '', 'orden:left-record': 'then' })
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
  expect(Object.fromEntries(held.items)).toEqual({ 'orden:former-keys-left': '', 'orden:workspace': 'big' })
})
test('a key nothing reads any more is let go', () => {
  const held = new Held()
  held.setItem('orden:toolbar', '[]')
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
test('a former key is gone for good only when a later start finds it gone, and no sync store stands under a former name', async () => {
  const held = new Held()
  const gone = (start: string | null) => formerKeysGone(() => Promise.resolve(start), held)
  expect(await gone('1')).toBe(true)
  held.setItem('orden:mirrors', 'then')
  expect(await gone('1')).toBe(false)
  carryKeys(held)
  expect(await gone(null)).toBe(false)
  expect([await gone('1'), await gone('1')]).toEqual([false, false])
  carryKeys(held)
  expect([await gone('2'), await gone('2'), await gone(null)]).toEqual([true, true, false])
})
