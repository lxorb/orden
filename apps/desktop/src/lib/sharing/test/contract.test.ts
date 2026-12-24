import { describe, expect, test } from 'vitest'
import { joining, managesSpace, members, share } from '../src/api'
import { isFull, readSeats } from '../src/sharing.svelte'

describe('the module stands on its own', () => {
  test('the invitation is there to read', () => {
    expect(joining.invitation).toBeNull()
  })
})
describe('the places in a space', () => {
  test('are full once every one is taken, or more, and never where nobody counted them', () => {
    expect(isFull({ used: 9, most: 10 })).toBe(false)
    expect(isFull({ used: 10, most: 10 })).toBe(true)
    expect(isFull({ used: 11, most: 10 })).toBe(true)
    expect(isFull(null)).toBe(false)
  })
  test('are read as a whole count used out of the most it holds, and nothing else', () => {
    expect(readSeats({ used: 3, most: 10 })).toEqual({ used: 3, most: 10 })
    expect(readSeats({ used: 12, most: 10 })).toEqual({ used: 12, most: 10 })
    expect(readSeats(null)).toBeNull()
    expect(readSeats(undefined)).toBeNull()
    expect(readSeats({ used: 3 })).toBeNull()
    expect(readSeats({ used: -1, most: 10 })).toBeNull()
    expect(readSeats({ used: 1.5, most: 10 })).toBeNull()
    expect(readSeats({ used: 0, most: 0 })).toBeNull()
  })
})
describe('the people in a space', () => {
  test('a folder that never reached the account is managed by whoever holds it', () => {
    expect(managesSpace('Nowhere')).toBe(true)
  })
  test('Settings reads them through a store of its own, apart from the Share sheet', () => {
    expect(members).not.toBe(share)
    expect(members.who).toBeNull()
  })
})
