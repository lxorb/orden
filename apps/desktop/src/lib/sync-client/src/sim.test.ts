import { describe, expect, test } from 'vitest'
import {
  act,
  apart,
  CALM,
  Clock,
  crowded,
  failedSeeds,
  markersIn,
  pass,
  Random,
  ReferenceAccount,
  replays,
  type Report,
  roads,
  SEEDED,
  settle,
  simulate,
  type Step,
  textOf,
  type View,
  type Walk,
} from '@orden/sync-core/sim'
import { engineDevice, EngineDevice, skewedDevice } from '../test/sim-device'
import { walked } from '../test/walks/walk'

const engine = (options: Walk): Promise<Report> => simulate({ ...options, device: engineDevice })
const skewed = (options: Walk): Promise<Report> => simulate({ ...options, device: skewedDevice })
const run = (script: readonly Step[]) => engine({ seed: 7, devices: 2, faults: CALM, script })
test.each([
  ['words', { seed: 7441019194 }],
  ['tree', crowded(1, 'tree')],
  ['order', crowded(1, 'order')],
  ['web', crowded(1, 'web')],
] as const)(
  'a %s walk of the engine run five times keeps every clientID and ends the same each time (lxorb/orden-issues#2092)',
  (_, options: Walk) => replays(() => engine(options)),
)
describe('scripted roads, the engine as every device', () => {
  roads(run)
  test("the space's own inbox made on two devices is one inbox with every task of both, once", async () => {
    const made = (device: number, marker: string) =>
      act(device, {
        t: 'create',
        folder: null,
        name: '.Inbox.md',
        words: `- [ ] Call the bank\n- [ ] Buy milk\n- [ ] ${marker}\n`,
      })
    const report = await run(apart([made(0, 'mk701z')], [made(1, 'mk702z')], pass(0), pass(1), settle))
    expect(report.failures).toEqual([])
    expect(report.held).toBe(0)
    const inboxes = report.account.entries.filter((one) => one.name.includes('Inbox'))
    expect(inboxes.map((one) => one.name)).toEqual(['.Inbox.md'])
    const text = textOf(report, '.Inbox.md')
    expect(markersIn(text)).toEqual(expect.arrayContaining(['mk701z', 'mk702z']))
    expect(text.match(/Call the bank/g)).toHaveLength(1)
    expect(text.match(/Buy milk/g)).toHaveLength(1)
  })
})
describe('an account that deletes a note without the words the deleting device had not seen', () => {
  const plant = 'delete-without-seen'
  test('is caught in a script', async () => {
    const script = [
      act(0, { t: 'type', note: 0, at: 0.5, words: 'mk901z' }),
      pass(0),
      settle,
      act(1, { t: 'delete', target: 0 }),
      pass(1),
      settle,
    ]
    const report = await engine({ seed: 7, devices: 2, faults: CALM, script, plant })
    expect(report.failures).toContain('mk901z was typed and is in no note and no version')
  })
  test('is caught by the random walks, without being told where to look', async () => {
    let seed = 20
    while (seed < 220 && !(await skewed({ seed, plant })).failures.length) seed += 1
    expect(seed).toBeLessThan(220)
  })
})
test('a view taken at any moment while a day note joins the one of the account holds its words (lxorb/orden-issues#3143)', async () => {
  const clock = new Clock()
  const account = new ReferenceAccount(clock, SEEDED)
  const made = async (seed: number, words: string) => {
    const device = new EngineDevice(`d${String(seed)}`, clock, new Random(seed), SEEDED)
    await device.act({ t: 'append-day', name: '2026-09-30.md', words })
    return device
  }
  const [first, second] = [await made(0, 'mk1z'), await made(2, 'mk2z')]
  await first.pass((...asked) => account.handle(first.id, ...asked))
  const views: Promise<View>[] = []
  const watch = async () => {
    for (let turn = 0; turn < 200; turn++) {
      views.push(second.view())
      await Promise.resolve()
    }
  }
  await second.pass((...asked) => {
    void watch()
    return account.handle(second.id, ...asked)
  })
  const seen = (await Promise.all(views)).map(({ texts }) => Object.values(texts).flatMap(markersIn))
  expect(seen.filter((markers) => !markers.includes('mk2z'))).toEqual([])
  expect(seen.at(-1)?.sort()).toEqual(['mk1z', 'mk2z'])
})
test('a note made offline with the words of one on the account, deleted, restored and typed in, hands those words to that note once (lxorb/orden-issues#2114)', async () => {
  const make = (device: number) =>
    act(device, { t: 'create', folder: null, name: 'untitled.md', words: 'milk eggs bread' })
  const restore = { t: 'restore' as const, id: '' }
  const report = await simulate({
    seed: 7,
    devices: 2,
    faults: CALM,
    script: [
      make(1),
      pass(1),
      settle,
      { t: 'offline', device: 0 },
      make(0),
      act(0, { t: 'delete', target: 0 }),
      act(0, restore),
      pass(0),
      settle,
      act(0, { t: 'type', note: 0, at: 0.9, words: 'mk1001z' }),
      { t: 'online', device: 0 },
      pass(0),
      settle,
      pass(1),
      settle,
    ],
    device: (...made) => {
      const device = engineDevice(...made)
      const perform = device.act.bind(device)
      device.act = async (action) => {
        if (action.t === 'delete')
          restore.id = (await device.view()).entries.find((one) => one.name === 'untitled.md')?.id ?? ''
        await perform(action)
      }
      return device
    },
  })
  expect(report.failures).toEqual([])
  expect(report.twins).toBe(1)
  expect(markersIn(textOf(report, 'untitled.md'))).toEqual(['mk1001z'])
  expect(report.account.entries.filter((one) => one.name.startsWith('untitled'))).toHaveLength(1)
})
describe('random walks, the engine as every device', () => {
  const SEEDS = 300
  test(`${String(SEEDS)} seeds hold every check`, async () => {
    expect(await walked(1, SEEDS)).toEqual([])
  }, 600_000)
  const ONCE_FAILED = [207340730, 207384677, 644000557, 611000297, 622002257, 1111002428, 1040542074]
  test.each(ONCE_FAILED)('seed %i, which once failed, holds every check', async (seed) => {
    expect((await engine({ seed })).failures).toEqual([])
  })
  test('seed 3012151, which lost words typed where an outside file edit cut text, holds every check (lxorb/orden-issues#2049)', async () => {
    expect((await engine({ seed: 3012151 })).failures).toEqual([])
  })
  test('seed 3314639, which showed a word twice after an outside file edit, holds every check (lxorb/orden-issues#2052)', async () => {
    expect((await engine({ seed: 3314639 })).failures).toEqual([])
  })
  test('seed 207966691, which showed twice words two devices each put back at one point, holds every check (lxorb/orden-issues#2045)', async () => {
    expect((await engine({ seed: 207966691 })).failures).toEqual([])
  })
  test.each([7432008592, 7444010520])(
    'seed %i, where two devices each wrote anew words the other had, holds every check (lxorb/orden-issues#2067)',
    async (seed) => {
      expect((await engine({ seed })).failures).toEqual([])
    },
  )
  test.each([
    ...[3315042, 7300569, 7325840, 7354357, 8121158, 8133661, 8138076].map((seed) => [seed, 'web'] as const),
    ...[7325568, 8114280, 8117130, 8118684].map((seed) => [seed, 'tree'] as const),
    [8175380, 'order'] as const,
  ])('seed %i of the %s on many devices keeps every word and file (lxorb/orden-issues#2060)', async (seed, mix) => {
    expect((await engine(crowded(seed, mix))).failures).toEqual([])
  })
  test('seed 8217595 of the tree on many devices, whose note moved into a new folder was deleted with it unsent, keeps every word (lxorb/orden-issues#2065)', async () => {
    expect((await engine(crowded(8217595, 'tree'))).failures).toEqual([])
  })
  test.each([8482890, 8515120])(
    'seed %i of the web, whose device restores a folder a restore inside it already brought back, keeps what was restored (lxorb/orden-issues#2057)',
    async (seed) => {
      expect((await engine(crowded(seed, 'web'))).failures).toEqual([])
    },
  )
  test.each([8165177, 8737717])(
    'seed %i of the web, whose folder delete is refused for what another device moved in, takes nothing it held (lxorb/orden-issues#2063)',
    async (seed) => {
      expect((await engine(crowded(seed, 'web'))).failures).toEqual([])
    },
  )
  test('seed 9213960 of the web, whose folder delete was answered before the feed, puts back nothing of it with the folder around it (lxorb/orden-issues#2075)', async () => {
    expect((await engine(crowded(9213960, 'web'))).failures).toEqual([])
  })
  test('seed 9206664 of the web, whose folder was put back into a folder not yet where the app shows it, makes no folder nobody holds (lxorb/orden-issues#2080)', async () => {
    expect((await engine(crowded(9206664, 'web'))).failures).toEqual([])
  })
  test.each([
    [207956886, 'tree'],
    [9841026582, 'web'],
    [9841028771, 'tree'],
  ] as const)(
    'seed %i of the %s, whose note was put back into a folder the account joined to another, is where it was put back and on disk where shown (lxorb/orden-issues#2089)',
    async (seed, mix) => {
      expect((await engine(crowded(seed, mix))).failures).toEqual([])
    },
  )
  test.each([
    [3200051322, 'tree'],
    [3200049342, 'web'],
  ] as const)(
    'seed %i of the %s, whose folder delete was answered after another device moved a folder out of it, keeps all that folder holds (lxorb/orden-issues#2108)',
    async (seed, mix) => {
      expect((await engine(crowded(seed, mix))).failures).toEqual([])
    },
  )
  test('seed 3310044798 of the web, whose link made twice was put back and renamed before its first pass, is where the account holds it (lxorb/orden-issues#2112)', async () => {
    expect((await engine(crowded(3310044798, 'web'))).failures).toEqual([])
  })
  test('seed 3200079351 of the web, whose copy deleted while its words joined the account’s was put back, keeps it as its own (lxorb/orden-issues#2084)', async () => {
    const report = await engine(crowded(3200079351, 'web'))
    expect(report.twins).toBe(2)
    expect(report.failures).toEqual([])
  })
})
describe('the tree walked at random, the engine as every device', () => {
  const SEEDS = 40
  const treeWalk = (seed: number) => ({ seed, devices: 4, steps: 60, mix: 'tree' }) as const
  test(`${String(SEEDS)} seeds converge with nothing duplicated, lost or cycled`, async () => {
    expect(await failedSeeds(1, SEEDS, (seed) => skewed(treeWalk(seed)))).toEqual([])
    const script = [
      ...[act(0, { t: 'mkdir', folder: null, name: 'Work' }), pass(0), settle, pass(1), settle],
      act(0, { t: 'create', folder: 0, name: 'Notes.md', words: 'mk7001z' }),
      ...[act(0, { t: 'delete', target: 0 }), pass(0), settle],
      ...[act(1, { t: 'rename', target: 0, name: 'Old' }), pass(1), settle, pass(0), settle],
    ]
    const opened = (seed: number) => skewed({ ...treeWalk(seed), script })
    expect(await failedSeeds(1, SEEDS, opened)).toEqual([])
    for (const seed of [10389, 11206]) expect((await opened(seed)).failures).toEqual([])
  }, 600_000)
  test('a note moved and deleted on one device is deleted on the one that was away', async () => {
    const NOTE = 0.4
    const report = await run([
      act(0, { t: 'mkdir', folder: null, name: 'Work' }),
      pass(0),
      settle,
      pass(1),
      settle,
      { t: 'offline', device: 1 },
      act(0, { t: 'move', target: NOTE, folder: 0 }),
      act(0, { t: 'delete', target: NOTE }),
      pass(0),
      settle,
      { t: 'online', device: 1 },
      pass(1),
      settle,
      pass(0),
      settle,
    ])
    expect(report.failures).toEqual([])
    expect(report.account.entries.map((one) => one.name).sort()).toEqual(['Ideas.md', 'Work'])
  })
  test('a note restored from the trash comes back as itself', async () => {
    expect((await engine(treeWalk(3))).failures).toEqual([])
  })
  test.each([
    ...[
      2412, 9654, 8388, 15786, 19363, 21591, 25006, 23076, 1039019400, 1039014819, 1039030794, 1039020613, 415938554,
      832000746,
    ].map((seed) => [seed, 'tree'] as const),
    [49850, 'order'] as const,
    [1039006626, 'web'] as const,
    [415934076, 'web'] as const,
    ...[50, 144, 554, 623, 1368, 1665, 1884, 1915, 2190].map((seed) => [seed, 'tree'] as const),
    ...[455, 771, 2254, 3003808, 3004075, 3009357, 3014156].map((seed) => [seed, 'web'] as const),
    ...[3000695, 3007508, 3211065, 3212663, 3214525].map((seed) => [seed, 'tree'] as const),
    [3007159, 'order'] as const,
  ])('seed %i of the %s on many devices loses no restore and no words', async (seed, mix) => {
    expect((await engine(crowded(seed, mix))).failures).toEqual([])
  })
})
test('30 seeds of rows arranged at random end with every row in the same place everywhere, the engine as every device', async () => {
  const order = (seed: number) => skewed({ seed, devices: 4, steps: 60, mix: 'order' })
  expect(await failedSeeds(1, 30, order)).toEqual([])
}, 600_000)
test('60 seeds of two people’s web notes in shared folders lose none to the other, the engine as every device (lxorb/orden-issues#1705)', async () => {
  expect(await failedSeeds(1, 60, (seed) => skewed(crowded(seed, 'web')))).toEqual([])
}, 600_000)
