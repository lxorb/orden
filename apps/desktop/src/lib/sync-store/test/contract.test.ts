import { describe, expect, test } from 'vitest'
import { syncStore } from '@orden/contracts'

const { sync } = await import('../src/api')
describe('the sync store', () => {
  test('starts off, holding no space and no note', () => {
    expect(sync.status).toBe('off')
    expect(sync.remoteIdFor('/spaces/Work')).toBeNull()
    expect(sync.tracked('/spaces/Work/Plan.md')).toBeNull()
  })
  test('serves what the lower modules ask of it through the sync.store port', () => {
    const store = syncStore()
    expect(store).not.toBeNull()
    expect(store?.remoteIdFor('/spaces/Work')).toBeNull()
    expect(store?.idOf('/spaces/Work/Plan.md')).toBeNull()
    expect(store?.entryIdAt('/spaces/Work', 'Plan.md')).toBeNull()
    expect(store?.engineReady).toBe(false)
    expect(store?.passing).toBe(false)
  })
})
