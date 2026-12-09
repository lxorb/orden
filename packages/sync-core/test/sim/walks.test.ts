import { expect, test } from 'vitest'
import { failedSeeds } from './roads'
import { simulate } from './run'

test('1000 seeds of the reference account and devices hold every check', async () => {
  expect(await failedSeeds(1, 1000, (seed) => simulate({ seed }))).toEqual([])
}, 600_000)
test('seed 415936635, whose device once showed a note it had deleted, holds every check', async () => {
  expect((await simulate({ seed: 415936635 })).failures).toEqual([])
})
test('seed 3212006, which lost words typed beside a copy of what the other side rewrote, holds every check (lxorb/orden-issues#2049)', async () => {
  expect((await simulate({ seed: 3212006 })).failures).toEqual([])
})
test('seed 8147019, whose device showed again a folder it had deleted, keeps every word (lxorb/orden-issues#2060)', async () => {
  expect((await simulate({ seed: 8147019 })).failures).toEqual([])
})
test.fails('known failure: seed 8159119 shows typed words twice (lxorb/orden-issues#2052)', async () => {
  expect((await simulate({ seed: 8159119 })).failures).toEqual([])
})
