import { describe, expect, test } from 'vitest'
import { hashedOf } from './protection.svelte'
import { hashPassword, matches } from './password'

const CHEAP = { n: 16, r: 1, p: 1 }
describe('the protection password', () => {
  test('is kept as a salted hash at the app’s cost, never as itself', async () => {
    const kept = await hashPassword('tulip ladder')
    expect(JSON.stringify(kept)).not.toContain('tulip')
    expect({ n: kept.n, r: kept.r, p: kept.p }).toEqual({ n: 32768, r: 8, p: 1 })
    expect((await hashPassword('tulip ladder', CHEAP)).salt).not.toBe(kept.salt)
  })
  test('opens with itself and nothing else', async () => {
    const kept = await hashPassword('tulip ladder', CHEAP)
    expect(await matches('tulip ladder', kept)).toBe(true)
    expect(await matches('tulip ladde', kept)).toBe(false)
    expect(await matches('', kept)).toBe(false)
  })
  test('is read back only as a hash the app could have written', async () => {
    const kept = await hashPassword('x', CHEAP)
    expect(hashedOf(JSON.parse(JSON.stringify(kept)))).toEqual(kept)
    expect(hashedOf({ ...kept, n: 1000 })).toBeNull()
    expect(hashedOf({ ...kept, hash: 1 })).toBeNull()
    expect(hashedOf('tulip')).toBeNull()
  })
  test('is never read back at a cost that would hold the app for minutes or take gigabytes', async () => {
    const kept = await hashPassword('x')
    expect(hashedOf({ ...kept, n: 1 << 20 })).toBeNull()
    expect(hashedOf({ ...kept, p: 16 })).toBeNull()
    expect(hashedOf({ ...kept, r: 32 })).toBeNull()
    expect(hashedOf({ ...kept, n: 1 << 16 })).toEqual({ ...kept, n: 1 << 16 })
  })
})
