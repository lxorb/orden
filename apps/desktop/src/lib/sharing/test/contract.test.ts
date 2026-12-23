import { describe, expect, test } from 'vitest'
import { joining, managesSpace, members, share } from '../src/api'
import { isFull } from '../src/sharing.svelte'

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
})
describe('the people in a space', () => {
  test('a folder that never reached the account is managed by whoever holds it', () => {
    expect(managesSpace('Nowhere')).toBe(true)
  })
  test('Settings reads them through a store of its own, apart from the Share sheet', () => {
    expect(members).not.toBe(share)
    expect(members.open).toBe(false)
    expect(members.who).toBeNull()
  })
})
