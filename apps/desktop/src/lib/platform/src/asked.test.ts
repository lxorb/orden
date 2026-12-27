import { mustTake, providePort, WriteRefused } from '@orden/contracts'
import { beforeEach, expect, test } from 'vitest'
import { brokeAsMeant } from '../../../../test/invariants'
import { asked, quietly, recentLog, SHARED_TO_READ } from './api'

const said: string[] = []
providePort('shell.notice', { say: (words: string) => said.push(words) })
beforeEach(() => {
  said.length = 0
})
test('a write a person asked for that the gate refuses tells them the folder may only be read, and gives nothing back', async () => {
  expect(await asked(() => Promise.reject(new WriteRefused('/Theirs/a.md', 'read')))).toBeNull()
  expect(said).toEqual([SHARED_TO_READ])
})
test('a write refused while the space’s role is not known tells the same as one shared to read', async () => {
  expect(await asked(() => Promise.reject(new WriteRefused('/Theirs/a.md', 'unguarded')))).toBeNull()
  expect(said).toEqual([SHARED_TO_READ])
})
test('a write that goes through gives its answer and tells nothing', async () => {
  expect(await asked(() => Promise.resolve('/Mine/a.md'))).toBe('/Mine/a.md')
  expect(said).toEqual([])
})
test('any other failure stays the caller’s, untold here', async () => {
  await expect(asked(() => Promise.reject(new WriteRefused('/a/../b.md', 'unclear')))).rejects.toThrow(WriteRefused)
  await expect(asked(() => Promise.reject(new Error('the disk is full')))).rejects.toThrow('the disk is full')
  expect(said).toEqual([])
})
test('a write the app did not take keeps the number of the system’s error in the log and shows only its reason', async () => {
  const why = 'could not write /Mine/Diary.md: Access is denied. (os error 5)'
  const error: unknown = await Promise.resolve()
    .then(() => mustTake('/Mine/Diary.md', { took: null, now: { kind: 'unread' }, why }))
    .catch((refused: unknown) => refused)
  expect(String(error)).toBe(why)
  quietly(error)
  expect(recentLog().at(-1)).toContain('NotTaken, os error 5')
  expect(recentLog().at(-1)).not.toMatch(/Mine|Diary|denied/)
})
test('a background write caught quietly is in the log without its path or words, and an unplain path still breaks the invariant', async () => {
  quietly(new WriteRefused('/Theirs/a.md', 'read'))
  quietly(new Error('/Mine/Diary.md: the disk is full'))
  quietly('/Mine/Diary.md is locked')
  const kept = recentLog().slice(-3)
  expect(kept.every((one) => one.includes('went on without it'))).toBe(true)
  expect(kept.join()).not.toMatch(/Mine|Theirs|Diary|disk|locked/)
  expect(() => quietly(new WriteRefused('/a/../b.md', 'unclear'))).toThrow('invariant broken')
  brokeAsMeant('a write names its place plainly')
  expect(said).toEqual([])
})
