import 'fake-indexeddb/auto'
import { expect, test, vi } from 'vitest'

test('a takeover of what an older version owed that is cut short ends at the next start, and owes nothing paid since', async () => {
  localStorage.setItem('orden:space-names-owed', JSON.stringify({ u1: { s5: 'Old', s6: 'Other' } }))
  const setItem = localStorage.setItem.bind(localStorage)
  const full = vi.spyOn(localStorage, 'setItem').mockImplementation((key, value) => {
    if (key.endsWith('s6')) throw new Error('full')
    setItem(key, value)
  })
  const first = await import('../src/lib/space-owed/src/api')
  full.mockRestore()
  expect(localStorage.getItem('orden:space-names-owed')).not.toBeNull()
  first.owe('u1', 'name', 's5', 'New')
  first.paid('u1', 'name', 's5', 'New')
  vi.resetModules()
  await (await import('../src/lib/storage/src/api')).takeBack(Promise.resolve(null))
  const next = await import('../src/lib/space-owed/src/api')
  expect(next.owed('u1', 'name')).toEqual({ s6: 'Other' })
  expect(localStorage.getItem('orden:space-names-owed')).toBeNull()
})
