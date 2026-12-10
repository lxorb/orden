import { describe, expect, test } from 'vitest'
import { frame, type Op } from '../../src/wire'
import { type Plant, ReferenceAccount } from './account'
import { judge, ledger, markersIn } from './checks'
import { CALM, Clock } from './network'
import { act, ownUnsent, pass, PLAN, roads, settle, textOf } from './roads'
import { type Report, type Step, simulate } from './run'

function run(script: readonly Step[], plant?: Plant): Promise<Report> {
  return simulate({ seed: 7, devices: 2, faults: CALM, script, ...(plant ? { plant } : {}) })
}
describe('scripted roads', () => roads(run))
describe('the planted bug', () => {
  const script: Step[] = [
    act(0, { t: 'type', note: PLAN, at: 0.5, words: 'mk901z' }),
    pass(0),
    settle,
    act(1, { t: 'delete', target: PLAN }),
    pass(1),
    settle,
  ]
  test('the reference account keeps words a delete never saw', async () => {
    expect((await run(script)).failures).toEqual([])
  })
  test('an account that deletes without the seen check is caught, scripted', async () => {
    const report = await run(script, 'delete-without-seen')
    expect(report.failures).toContain('mk901z was typed and is in no note and no version')
  })
  test('and caught by the random walks, without being told where to look', async () => {
    let caught = 0
    for (let seed = 1; seed <= 200; seed++) {
      const report = await simulate({ seed, plant: 'delete-without-seen' })
      if (report.failures.length) caught += 1
    }
    expect(caught).toBeGreaterThan(0)
  })
})
test('a note made offline with the words of one on the account, deleted, restored and typed in, hands those words to that note once (lxorb/orden-issues#2114)', async () => {
  const report = await run([
    act(1, { t: 'create', folder: null, name: 'untitled.md', words: 'milk eggs bread' }),
    pass(1),
    settle,
    { t: 'offline', device: 0 },
    act(0, { t: 'create', folder: null, name: 'untitled.md', words: 'milk eggs bread' }),
    act(0, { t: 'delete', target: 0 }),
    act(0, { t: 'restore', id: 'd0-1' }),
    pass(0),
    settle,
    act(0, { t: 'type', note: 0, at: 0.9, words: 'mk1001z' }),
    { t: 'online', device: 0 },
    pass(0),
    settle,
    pass(1),
    settle,
  ])
  expect(report.failures).toEqual([])
  expect(markersIn(textOf(report, 'untitled.md'))).toEqual(['mk1001z'])
  expect(report.account.entries.filter((one) => one.name.startsWith('untitled'))).toHaveLength(1)
})
describe('a folder made apart and folded into one of its name (#2386)', () => {
  async function folded(after: Op[] = []) {
    const account = new ReferenceAccount(new Clock(), [])
    const send = (device: string, ops: Op[]) => account.handle(device, 'ops', frame({ ops }))
    await send('a', [{ op: 'a1', t: 'mkdir', id: 'here', parent: null, name: 'Trip', seen: 0 }])
    await send('b', [
      { op: 'b1', t: 'mkdir', id: 'away', parent: null, name: 'Trip', mergeable: true, seen: 0 },
      { op: 'b2', t: 'delete', id: 'away', seen: 0 },
      { op: 'b3', t: 'restore', id: 'away', seen: 0 },
    ])
    await send('a', after)
    const book = ledger(['here', 'away'])
    book.deleted.set('away', 1)
    book.restored.set('away', 2)
    return { view: await account.view(), book }
  }
  test('the account names the folder an id was folded into', async () => {
    const { view } = await folded()
    expect(view.aliases).toEqual({ away: 'here' })
    expect(view.entries.map((entry) => entry.id)).toEqual(['here'])
  })
  test('a folded id that was restored is found under the folder it was folded into', async () => {
    const { view, book } = await folded()
    expect(judge(book, view, [], [])).toEqual([])
    expect(judge(book, { ...view, aliases: {} }, [], [])).toContain('away was restored and is not there')
  })
  test('the folder it was folded into, deleted after the restore, is not owed', async () => {
    const { view, book } = await folded([{ op: 'a2', t: 'delete', id: 'here', seen: 99 }])
    book.deleted.set('here', 3)
    expect(view.entries).toEqual([])
    expect(judge(book, view, [], [])).toEqual([])
    book.deleted.set('here', 0)
    expect(judge(book, view, [], [])).toContain('here was restored and is not there')
  })
})
describe('a device still holding words when every text looks settled (#2521)', () => {
  test('its push, answered as moved while the text stays the same, still reaches the account', async () => {
    const report = await run([act(0, { t: 'type', note: PLAN, at: 0.5, words: 'mk811z' })], 'raced-pushes')
    expect(report.failures).toEqual([])
    expect(markersIn(textOf(report, 'Plan.md'))).toContain('mk811z')
  })
  test('seed 1039008455 loses no words a push lost and a race held back', async () => {
    expect((await simulate({ seed: 1039008455 })).failures).toEqual([])
  })
})
describe('a device that heeds its own unsent deletes and coalesced creates, as the desktop client does (#2521)', () => {
  ownUnsent((script, faults) => simulate({ seed: 7, devices: 2, faults, script }))
  test.each([1039011940, 1039012953, 1039307628, 1039025694])(
    'seed %i loses no words and doubles none',
    async (seed) => {
      expect((await simulate({ seed })).failures).toEqual([])
    },
  )
})
describe('a marker both sides put at one point (lxorb/orden-issues#2115)', () => {
  const twice = (base: string, local: string, remote: string, text: string) =>
    judge(
      ledger([]),
      { entries: [], texts: { n: text }, versions: [] },
      [],
      [{ id: 'n', base, local, remote, times: { local: 1, remote: 2 }, held: false }],
    )
  test('may be said twice where both only added there, worded apart', () => {
    const [base, mine, theirs] = ['Intro.\n\nOutro.\n', 'mk5z ship on Monday.\n\n', 'mk5z ship on Tuesday.\n\n']
    const local = base.replace('Outro', `${mine}Outro`)
    const remote = base.replace('Outro', `${theirs}Outro`)
    expect(twice(base, local, remote, base.replace('Outro', `${mine}${theirs}Outro`))).toEqual([])
  })
  test.each([
    ['the mk1z', 'mk2z the eggs', 'mk2z the\nthe mk1z', 'mk2z the\nmk2z the eggs', 'mk2z'],
    [
      'plan mk1z we we we the',
      '# mk10z mk11z mk12z mk13z plan mk14z',
      '# mk15z mk11z mk10z mk12z\n\nplan mk1z we we we the',
      '# mk15z mk11z mk10z mk12z\n\n# mk10z mk11z mk12z mk13z plan mk14z',
      'mk10z',
    ],
  ])('is said twice where one side cut words a word away from it: %j', (base, local, remote, text, marker) => {
    expect(twice(base, local, remote, text)).toContain(`${marker} is in n twice`)
    expect(twice(base, remote, local, text)).toContain(`${marker} is in n twice`)
  })
})
