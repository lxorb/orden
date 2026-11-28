import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { settingsPartsIn } from '@orden/contracts'
import { Avatar, card, DeleteAccount, Faces, profileRows, Security, SignIn } from '../src/api'

const SRC = join(import.meta.dirname, '../src')
describe('the module stands on its own', () => {
  test('reads the account only through its api', () => {
    const reaching = readdirSync(SRC).filter((name) =>
      /accounts\/src\/(?!api')/.test(readFileSync(join(SRC, name), 'utf8')),
    )
    expect(reaching).toEqual([])
  })
  test('offers the sheets and the faces as components, and no card is open', () => {
    for (const one of [Avatar, Faces, Security, SignIn, DeleteAccount, profileRows]) {
      expect(typeof one).toBe('function')
    }
    expect(card.shown).toBeNull()
  })
})
describe('the members of a space', () => {
  test('are the Members page of Settings, in a card, hidden while signed out (#2617)', () => {
    const [part, ...more] = settingsPartsIn('members')
    expect(more).toEqual([])
    expect(part?.card).toBe(true)
    expect(part?.shown()).toBe(false)
    expect(part?.places?.()[0]?.text).toContain('Admin')
  })
})
