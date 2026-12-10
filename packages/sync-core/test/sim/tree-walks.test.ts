import { describe, expect, test } from 'vitest'
import { failedSeeds } from './roads'
import { type Crowd, crowded, simulate } from './run'

const SEEDS = 200
const five = (seed: number, mix: Crowd) => ({ seed, devices: 5, steps: 80, mix })
describe('the tree, walked at random on five devices', () => {
  test.each(['tree', 'order', 'web'] as const)(
    'the %s converges with nothing duplicated, lost, cycled or out of place',
    async (mix) => {
      expect(await failedSeeds(1, SEEDS, (seed) => simulate(five(seed, mix)))).toEqual([])
    },
  )
  test.each([113, 122, 146, 149, 188, 720, 1151, 632])(
    'seed %i keeps what was restored and loses no words to a folder delete',
    async (seed) => {
      expect((await simulate(five(seed, 'tree'))).failures).toEqual([])
    },
  )
  test.each([
    ...[528, 558, 7323474, 3200038615, 5141012488].map((seed) => [seed, 'order'] as const),
    ...[226, 1402, 4561, 5244, 5352, 3175, 3900, 2316, 23652, 415930908, 3119703].map(
      (seed) => [seed, 'tree'] as const,
    ),
    ...[1039015008, 415930667, 7373083, 1206138392, 1206155395].map((seed) => [seed, 'web'] as const),
  ])(
    'seed %i of the %s on many devices reads every note as the account does and keeps every word',
    async (seed, mix) => {
      expect((await simulate(crowded(seed, mix))).failures).toEqual([])
    },
  )
  test('seed 2116101829 of the tree, where a folder came back only through a note made and deleted in it before a pass, keeps the name it was given (lxorb/orden-issues#2116)', async () => {
    expect((await simulate(crowded(2116101829, 'tree'))).failures).toEqual([])
  })
  test('seed 1424 of the web, where a rename sent after the item joined its twin was answered gone, keeps the name (lxorb/orden-issues#2116)', async () => {
    expect((await simulate(crowded(1424, 'web'))).failures).toEqual([])
  })
  test.each([
    [8105173, 'order'],
    [8141918, 'tree'],
  ] as const)(
    'seed %i of the %s, whose device showed again a folder it had deleted, keeps every word (lxorb/orden-issues#2060)',
    async (seed, mix) => {
      expect((await simulate(crowded(seed, mix))).failures).toEqual([])
    },
  )
  test('seed 4114021357 of the order, where words brought back a note another device had moved into a folder and deleted, and the writer dragged the note and deleted the folder before it heard, keeps every word (lxorb/orden-issues#2117)', async () => {
    expect((await simulate(crowded(4114021357, 'order'))).failures).toEqual([])
  })
})
