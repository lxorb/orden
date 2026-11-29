import { afterEach, describe, expect, test, vi } from 'vitest'
import { UNDO_LINGER } from '../../undo-toast/src/api'
import { syncTrouble } from './trouble.svelte'

describe('what went wrong in a sync', () => {
  afterEach(() => {
    syncTrouble.forget()
    vi.useRealTimers()
  })
  test('shows for a moment, and stays as the last word of the Sync page', () => {
    vi.useFakeTimers()
    syncTrouble.show('No room on the account for photo.png')
    expect(syncTrouble.said).toBe('No room on the account for photo.png')
    vi.advanceTimersByTime(UNDO_LINGER + 1)
    expect(syncTrouble.said).toBeNull()
    expect(syncTrouble.last).toBe('No room on the account for photo.png')
  })
  test('the newest word wins, and signing out forgets it', () => {
    syncTrouble.show('The account would not take a.png')
    syncTrouble.show('Plan is too large to sync')
    expect(syncTrouble.last).toBe('Plan is too large to sync')
    syncTrouble.forget()
    expect(syncTrouble.said).toBeNull()
    expect(syncTrouble.last).toBeNull()
  })
})
