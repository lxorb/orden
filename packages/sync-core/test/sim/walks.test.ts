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
