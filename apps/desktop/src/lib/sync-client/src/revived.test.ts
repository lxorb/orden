import { beforeEach, describe, expect, test, vi } from 'vitest'
import { providePort } from '@orden/contracts'
import { memoryStorage } from '../../../../test/disk'

vi.stubGlobal('localStorage', memoryStorage())
const disk = new Set<string>()
providePort('backend.web', {
  invoke: <T>(command: string, args?: Record<string, unknown>) =>
    Promise.resolve((command === 'path_exists' ? disk.has(String(args?.path)) : 0) as T),
})
const { buried, protection } = await import('../../protect/src/api')
const { calledAlso, landing, revived } = await import('./revived')
const brought = (path: string, id: string, then: () => Promise<void> = () => Promise.resolve()) =>
  landing(path, id, '/s', 'space-1', then)
beforeEach(() => localStorage.clear())
describe('a locked note deleted here that sync brings back', () => {
  test('is locked again, because an edit elsewhere beat the delete', async () => {
    protection.set('/s', '/s/Diary.md', 'password')
    await protection.gone('/s/Diary.md', '/s', 'n1')
    expect(protection.locked('/s/Diary.md')).toBe(false)
    await brought('/s/Diary.md', 'n1')
    expect(protection.locked('/s/Diary.md')).toBe(true)
    protection.set('/s', '/s/Diary.md', null)
  })
  test('but a new note another device made at that name does not take the lock away from the one deleted', async () => {
    protection.set('/s', '/s/Diary.md', 'password')
    await protection.gone('/s/Diary.md', '/s', 'n1')
    await brought('/s/Diary.md', 'n2')
    expect(protection.locked('/s/Diary.md')).toBe(false)
    await protection.cameBack('/s/Diary 2.md', '/s', 'n1')
    expect(protection.locked('/s/Diary 2.md')).toBe(true)
    protection.set('/s', '/s/Diary 2.md', null)
  })
  test('is locked again when it went to the trash here under a trash id', async () => {
    protection.set('/s', '/s/Plan.md', 'password')
    await calledAlso('trash-7', 'n7')
    await protection.gone('/s/Plan.md', '/s', 'trash-7')
    await brought('/s/Plan.md', 'n7')
    expect(protection.locked('/s/Plan.md')).toBe(true)
    protection.set('/s', '/s/Plan.md', null)
  })
  test('is locked before its file is there, and leaves no lock when the file could not be written', async () => {
    protection.set('/s', '/s/Plan.md', 'password')
    await protection.gone('/s/Plan.md', '/s', 'n8')
    const refused = brought('/s/Plan.md', 'n8', () => {
      expect(protection.locked('/s/Plan.md')).toBe(true)
      return Promise.reject(new Error('changed'))
    })
    await expect(refused).rejects.toThrow('changed')
    expect(protection.locked('/s/Plan.md')).toBe(false)
    await brought('/s/Plan.md', 'n8')
    expect(protection.locked('/s/Plan.md')).toBe(true)
  })
  test('stays locked when its file was written and only the answer was lost', async () => {
    protection.set('/s', '/s/Lost.md', 'password')
    await protection.gone('/s/Lost.md', '/s', 'n11')
    const lost = brought('/s/Lost.md', 'n11', () => {
      disk.add('/s/Lost.md')
      return Promise.reject(new Error('no answer'))
    })
    await expect(lost).rejects.toThrow('no answer')
    expect(protection.locked('/s/Lost.md')).toBe(true)
  })
  test('is locked with its whole space when the account gives a deleted space back, and only that once', async () => {
    protection.set('/s', '/s', 'password')
    await protection.forget('/s', 'space-1')
    await brought('/s/Plan.md', 'n9', () => {
      expect(protection.ways('/s')).toEqual({ '': 'password' })
      return Promise.resolve()
    })
    protection.set('/s', '/s', null)
    await brought('/s/Trip.md', 'n10')
    expect(protection.ways('/s')).toEqual({})
  })
  test('is locked again when it comes back from a deleted locked folder', async () => {
    protection.set('/s', '/s/Private', 'password')
    await protection.gone('/s/Private', '/s', 'folder-id')
    await brought('/s/Private/Diary.md', 'note-id')
    expect(protection.locked('/s/Private/Diary.md')).toBe(true)
    protection.set('/s', '/s/Private/Diary.md', null)
  })
})
describe('the deleted copy of a locked note that sync brought back', () => {
  test('stays locked when it is put back from Recently deleted beside it', async () => {
    protection.set('/s', '/s/Plan.md', 'password')
    await calledAlso('trash-7', 'n7')
    await protection.gone('/s/Plan.md', '/s', 'trash-7')
    await brought('/s/Plan.md', 'n7')
    expect(protection.locked('/s/Plan.md')).toBe(true)
    expect((await buried()).waits('trash-7', '/s', 'Plan.md')).toBe(true)
    await protection.cameBack('/s/Plan 2.md', '/s', 'trash-7')
    expect(protection.locked('/s/Plan 2.md')).toBe(true)
    expect(protection.agentsMay('/s/Plan 2.md')).toBe(false)
  })
  test('stays locked when its account delete is undone beside it', async () => {
    protection.set('/s', '/s/Diary.md', 'password')
    await protection.gone('/s/Diary.md', '/s', 'n1')
    await brought('/s/Diary.md', 'n1')
    expect((await buried()).waits(null, null, '')).toBe(true)
    await protection.cameBack('/s/Diary 2.md', '/s', 'n1')
    expect(protection.locked('/s/Diary 2.md')).toBe(true)
  })
})
test('every entry that comes back, and the folders above it, are told by their own ids', async () => {
  const ids: Record<string, string> = { '/s/Trip': 'f1', '/s/Trip/Plan.md': 'n1' }
  const told: string[] = []
  await revived(
    '/s/Trip/Plan.md',
    (path) => ids[path],
    ['/s'],
    (path, id) => told.push(`${id} ${path}`),
  )
  expect(told).toEqual(['n1 /s/Trip/Plan.md', 'f1 /s/Trip'])
})
