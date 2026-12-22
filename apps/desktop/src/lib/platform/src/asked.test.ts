import { providePort, WriteRefused } from '@orden/contracts'
import { beforeEach, expect, test } from 'vitest'
import { brokeAsMeant } from '../../../../test/invariants'
import { asked, quietly, SHARED_TO_READ } from './api'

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
test('a write that does not name its place plainly is reported as a broken invariant and tells nothing', async () => {
  await expect(asked(() => Promise.reject(new WriteRefused('/a/../b.md', 'unclear')))).rejects.toThrow(
    'invariant broken',
  )
  brokeAsMeant('a write names its place plainly')
  expect(said).toEqual([])
})
test('a write that goes through gives its answer and tells nothing', async () => {
  expect(await asked(() => Promise.resolve('/Mine/a.md'))).toBe('/Mine/a.md')
  expect(said).toEqual([])
})
test('any other failure stays the caller’s, untold here', async () => {
  await expect(asked(() => Promise.reject(new Error('the disk is full')))).rejects.toThrow('the disk is full')
  expect(said).toEqual([])
})
test('a background write caught quietly tells nothing, and an unplain path still breaks the invariant', async () => {
  quietly(new WriteRefused('/Theirs/a.md', 'read'))
  quietly(new Error('the disk is full'))
  expect(() => quietly(new WriteRefused('/a/../b.md', 'unclear'))).toThrow('invariant broken')
  brokeAsMeant('a write names its place plainly')
  expect(said).toEqual([])
})
