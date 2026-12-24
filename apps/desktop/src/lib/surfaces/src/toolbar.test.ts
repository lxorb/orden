import { expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/disk'

vi.stubGlobal('localStorage', memoryStorage())
const { barFor, glyphFor, markFor } = await import('./toolbar.svelte')
const { nameFor } = await import('../../shortcuts/src/api')
test('both bars hold every button they name, and each wears an icon or a mark and has a name', () => {
  expect([barFor(true).length, barFor(false).length]).toEqual([10, 9])
  for (const id of [...barFor(true), ...barFor(false)]) {
    expect(glyphFor(id) ?? markFor(id), id).toBeTruthy()
    expect(nameFor(id)).not.toBe(id)
  }
})
