import { expect, test } from 'vitest'
import { syncTrouble } from './trouble.svelte'

test('what went wrong in a sync stays as the last word of the Sync page until the reader signs out', () => {
  syncTrouble.say('The account would not take a.png')
  syncTrouble.dismiss()
  syncTrouble.say('Plan is too large to sync')
  syncTrouble.dismiss()
  expect([syncTrouble.now, syncTrouble.last]).toEqual([null, 'Plan is too large to sync'])
  syncTrouble.say('No room on the account for photo.png')
  syncTrouble.forget()
  expect([syncTrouble.now, syncTrouble.last]).toEqual([null, null])
})
