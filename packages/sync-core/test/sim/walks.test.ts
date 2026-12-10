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
test.each([
  8159119, 7412026036, 7412041455, 7412073371, 1206164045, 1206167449, 1209247421, 9264184, 9277640, 9813025430,
  7451055463, 7461077026,
])(
  'seed %i, where two devices each put back words a third had cut, says them once (lxorb/orden-issues#2067)',
  async (seed) => {
    expect((await simulate({ seed })).failures).toEqual([])
  },
)
test.each([9227262, 7441019194, 9690075408, 9690016063])(
  'seed %i, where a merge glued two words and so hid one said twice, holds every check (lxorb/orden-issues#2068)',
  async (seed) => {
    expect((await simulate({ seed })).failures).toEqual([])
  },
)
test('seed 7471074433, where two devices each put back a heading and one cut the paragraph after it, holds every check (lxorb/orden-issues#2087)', async () => {
  expect((await simulate({ seed: 7471074433 })).failures).toEqual([])
})
test('seed 5124061266, where a CRDT text glued a word that was said again later, holds every check (lxorb/orden-issues#2111)', async () => {
  expect((await simulate({ seed: 5124061266 })).failures).toEqual([])
})
test.each([1504, 2695, 2116042303, 2116014194, 2116070427, 2116076097])(
  'seed %i, where a day note renamed while its create joined its twin kept its old name, holds every check (lxorb/orden-issues#2116)',
  async (seed) => {
    expect((await simulate({ seed })).failures).toEqual([])
  },
)
test.each([20034, 21214, 21862, 22165, 22738])(
  'seed %i, where a device renamed a day note after its own made the same day note joined it, holds every check (lxorb/orden-issues#2116)',
  async (seed) => {
    expect((await simulate({ seed })).failures).toEqual([])
  },
)
