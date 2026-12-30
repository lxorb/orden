import { describe, expect, test } from 'vitest'
import { joining, managesSpace } from '../src/api'
import { members, share } from '../src/late'

describe('the module stands on its own', () => {
  test('the invitation is there to read', () => {
    expect(joining.invitation).toBeNull()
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
