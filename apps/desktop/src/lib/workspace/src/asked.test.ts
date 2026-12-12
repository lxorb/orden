import { WriteRefused } from '@orden/contracts'
import { beforeEach, expect, test } from 'vitest'
import { asked, notices, SHARED_TO_READ } from './api'

beforeEach(async () => (await notices()).gateNote.dismiss())
test('a write a person asked for that the gate refuses tells them the folder may only be read, and gives nothing back', async () => {
  expect(await asked(() => Promise.reject(new WriteRefused('/Theirs/a.md', 'read')))).toBeNull()
  expect((await notices()).gateNote.said).toBe(SHARED_TO_READ)
})
test('a write that goes through gives its answer and tells nothing', async () => {
  expect(await asked(() => Promise.resolve('/Mine/a.md'))).toBe('/Mine/a.md')
  expect((await notices()).gateNote.said).toBeNull()
})
test('any other failure stays the caller’s, untold here', async () => {
  await expect(asked(() => Promise.reject(new Error('the disk is full')))).rejects.toThrow('the disk is full')
  expect((await notices()).gateNote.said).toBeNull()
})
