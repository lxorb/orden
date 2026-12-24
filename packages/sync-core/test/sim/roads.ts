import { describe, expect, test, vi } from 'vitest'
import * as Y from 'yjs'
import { ReferenceAccount } from './account'
import type { Action } from './adapters'
import { markersIn } from './checks'
import { type Faults, PATIENCE } from './network'
import type { Report, Step } from './run'
import { pushRequestOf, unframe } from '../../src/wire'

export const settle: Step = { t: 'wait', ticks: 40 }
const PLAN = 0
export const act = (device: number, action: Action): Step => ({ t: 'act', device, action })
export const pass = (device: number): Step => ({ t: 'pass', device })
export function textOf(report: Report, name: string): string {
  const entry = report.account.entries.find((one) => one.name === name)
  return entry ? (report.account.texts[entry.id] ?? '') : ''
}
export function apart(here: readonly Step[], there: readonly Step[], ...after: Step[]): Step[] {
  return [
    { t: 'offline', device: 0 },
    ...here,
    ...there,
    pass(1),
    settle,
    { t: 'online', device: 0 },
    pass(0),
    settle,
    ...after,
  ]
}
export async function failedSeeds(
  from: number,
  count: number,
  report: (seed: number) => Promise<Report>,
): Promise<string[]> {
  const failed: string[] = []
  for (let seed = from; seed < from + count && failed.length < 5; seed++) {
    const { failures } = await report(seed)
    if (failures.length) failed.push(`seed ${String(seed)}: ${failures.join('; ')}`)
  }
  return failed
}
async function walkedOnce(run: () => Promise<Report>) {
  const said = vi.spyOn(console, 'log').mockImplementation(() => undefined)
  const heard = vi.spyOn(ReferenceAccount.prototype, 'handle')
  try {
    const { trace, account, failures } = await run()
    const clients = heard.mock.calls.flatMap(([, route, body]) =>
      (route === 'push' ? (pushRequestOf(unframe(body))?.docs ?? []) : []).flatMap((doc) => [
        ...Y.decodeStateVector(Y.encodeStateVectorFromUpdateV2(doc.update)).keys(),
      ]),
    )
    const moved = said.mock.calls.filter((call) => call.some((part) => String(part).includes('client-id'))).length
    return { moved, clients, trace, account, failures }
  } finally {
    said.mockRestore()
    heard.mockRestore()
  }
}
export async function replays(run: () => Promise<Report>): Promise<void> {
  const first = await walkedOnce(run)
  expect(first.moved).toBe(0)
  expect(new Set(first.clients).size).toBeGreaterThan(2)
  for (let again = 1; again < 5; again++) expect(await walkedOnce(run)).toEqual(first)
}
export function roads(run: (script: readonly Step[]) => Promise<Report>): void {
  test('road 2: the laptop that was closed merges character by character, asking nothing', async () => {
    const report = await run(
      apart(
        [act(0, { t: 'type', note: PLAN, at: 0, words: 'laptop mk101z' })],
        [act(1, { t: 'type', note: PLAN, at: 1, words: 'phone mk102z' })],
      ),
    )
    expect(report.failures).toEqual([])
    expect(report.held).toBe(0)
    expect(markersIn(textOf(report, 'Plan.md'))).toEqual(expect.arrayContaining(['mk101z', 'mk102z']))
    expect(report.account.entries.filter((one) => one.name.includes('from another'))).toEqual([])
  })
  test('road 4: two Untitled.md made apart are two notes, the second numbered', async () => {
    const make = (device: number, words: string) =>
      act(device, { t: 'create', folder: null, name: 'Untitled.md', words })
    const report = await run(apart([make(0, 'mk201z')], [make(1, 'mk202z')]))
    expect(report.failures).toEqual([])
    const names = report.account.entries.map((one) => one.name).sort()
    expect(names).toEqual(['Ideas.md', 'Plan.md', 'Untitled 2.md', 'Untitled.md'])
  })
  test('road 5: a delete landing first is undone by the edit that was written meanwhile', async () => {
    const report = await run(
      apart([act(0, { t: 'type', note: PLAN, at: 0.5, words: 'mk301z' })], [act(1, { t: 'delete', target: PLAN })]),
    )
    expect(report.failures).toEqual([])
    expect(textOf(report, 'Plan.md')).toContain('mk301z')
  })
  test('road 5, the other order: an edit landing first refuses the delete that had not seen it', async () => {
    const report = await run([
      act(0, { t: 'type', note: PLAN, at: 0.5, words: 'mk302z' }),
      pass(0),
      settle,
      act(1, { t: 'delete', target: PLAN }),
      pass(1),
      settle,
    ])
    expect(report.failures).toEqual([])
    expect(textOf(report, 'Plan.md')).toContain('mk302z')
  })
  test('road 6: a rename made offline and an edit made elsewhere both hold', async () => {
    const report = await run(
      apart(
        [act(0, { t: 'rename', target: PLAN, name: 'Renamed.md' })],
        [act(1, { t: 'type', note: PLAN, at: 0.3, words: 'mk401z' })],
      ),
    )
    expect(report.failures).toEqual([])
    expect(textOf(report, 'Renamed.md')).toContain('mk401z')
    expect(textOf(report, 'Plan.md')).toBe('')
  })
  describe('a note copied offline where the account has one of its name (lxorb/orden-issues#2044)', () => {
    const holding = (report: Report, words: string) =>
      report.account.entries.filter((one) => report.account.texts[one.id] === words)
    const copy = (device: number, words: string, folder: number | null = null) =>
      act(device, { t: 'create', folder, name: 'Copy.md', words })
    const twoNotes = (report: Report, mine: string, theirs: string) => {
      expect(report.failures).toEqual([])
      const [here, there] = [holding(report, mine), holding(report, theirs)]
      expect([...here, ...there].map((one) => one.name).sort()).toEqual(['Copy 2.md', 'Copy.md'])
      expect(report.account.entries.filter((one) => one.name.startsWith('Copy'))).toHaveLength(2)
    }
    test('with other words, both notes stay, each with its own words', async () => {
      twoNotes(await run(apart([copy(0, 'mk451z')], [copy(1, 'mk452z')], pass(1), settle)), 'mk451z', 'mk452z')
    })
    test('renamed to that name before it was sent, with other words, both notes stay', async () => {
      const draft = act(0, { t: 'create', folder: null, name: 'Draft.md', words: 'mk453z' })
      const renamed = act(0, { t: 'rename', target: 0, name: 'Copy.md' })
      const report = await run(apart([draft, renamed], [copy(1, 'mk454z')], pass(1), settle))
      twoNotes(report, 'mk453z', 'mk454z')
      expect(report.account.entries.filter((one) => one.name === 'Draft.md')).toEqual([])
    })
    test('with the same words, it joins the account’s note, which holds them once', async () => {
      const same = 'the very same words'
      const report = await run(apart([copy(0, same)], [copy(1, same)], pass(1), settle))
      expect(report.failures).toEqual([])
      expect(report.twins).toBe(1)
      const copies = report.account.entries.filter((one) => one.name.startsWith('Copy'))
      expect(copies.map((one) => [one.name, report.account.texts[one.id]])).toEqual([['Copy.md', same]])
    })
    test('with the same words, its answer lost and sent again, then cut and typed on both sides, keeps what each typed and cut, asking nothing (lxorb/orden-issues#2069)', async () => {
      const same = 'Monday Tuesday Friday\n\nmilk eggs bread\n'
      const report = await run([
        act(1, { t: 'delete', target: 0 }),
        act(1, { t: 'delete', target: 0 }),
        pass(1),
        settle,
        pass(0),
        settle,
        { t: 'offline', device: 0 },
        copy(0, same),
        copy(1, same),
        pass(1),
        settle,
        { t: 'online', device: 0 },
        { t: 'lose', device: 0 },
        pass(0),
        { t: 'wait', ticks: PATIENCE + 10 },
        act(0, { t: 'cut', note: 0, at: 0, length: 7 }),
        act(0, { t: 'type', note: 0, at: 1, words: 'mk611z' }),
        act(1, { t: 'cut', note: 0, at: 0.7, length: 5 }),
        act(1, { t: 'type', note: 0, at: 0, words: 'mk612z' }),
        pass(1),
        settle,
        pass(0),
        settle,
      ])
      expect(report.failures).toEqual([])
      expect(report.held).toBe(0)
      expect(report.twins).toBe(1)
      const texts = report.account.entries.flatMap((one) => report.account.texts[one.id] ?? [])
      expect(markersIn(texts.join(' ')).sort()).toEqual(['mk611z', 'mk612z'])
      for (const text of texts) expect(text.includes('Tuesday') && text.includes('eggs')).toBe(false)
    })
    test('in another folder, with the same words, both notes stay, each in its folder', async () => {
      const same = 'the very same words'
      const work = act(0, { t: 'mkdir', folder: null, name: 'Work' })
      const report = await run(apart([work, copy(0, same, 0)], [copy(1, same)], pass(1), settle))
      expect(report.failures).toEqual([])
      const folder = report.account.entries.find((one) => one.name === 'Work')?.id
      const notes = holding(report, same)
      expect(notes.map((one) => [one.parent === folder, one.name]).sort()).toEqual([
        [false, 'Copy.md'],
        [true, 'Copy.md'],
      ])
    })
  })
  test.each([0, 1])("the day's note made on two devices, first on %i, is one note with both lines", async (first) => {
    const append = (device: number, words: string) => act(device, { t: 'append-day', name: '2026-09-30.md', words })
    const [last, both] = [1 - first, [append(0, 'mk501z'), append(1, 'mk502z')]]
    const report = await run([...both, pass(first), settle, pass(last), settle, pass(first), settle])
    expect(report.failures).toEqual([])
    const days = report.account.entries.filter((one) => one.name.startsWith('2026-09-30'))
    expect(days).toHaveLength(1)
    expect(markersIn(textOf(report, '2026-09-30.md'))).toEqual(expect.arrayContaining(['mk501z', 'mk502z']))
  })
  test('a sentence rewritten on both sides is held and asked, and Keep both keeps both', async () => {
    const rewrite = (device: number, words: string): Step[] => [
      act(device, { t: 'cut', note: PLAN, at: 0, length: 36 }),
      act(device, { t: 'type', note: PLAN, at: 0, words }),
    ]
    const report = await run(
      apart(
        rewrite(0, 'Let us hold the whole release until every reviewer has signed off mk601z'),
        rewrite(1, 'The release goes out on Friday morning whatever the review says mk602z'),
        { t: 'answer', device: 0, choice: 'both' },
        pass(0),
        settle,
      ),
    )
    expect(report.failures).toEqual([])
    expect(report.held).toBeGreaterThan(0)
    const everything = Object.values(report.account.texts).join('\n')
    expect(everything).toContain('mk601z')
    expect(everything).toContain('mk602z')
    expect(report.account.entries.some((one) => one.name === 'Plan (d0).md')).toBe(true)
  })
  test('a crash loses only what was typed since the last save, and nothing after relaunch', async () => {
    const report = await run([
      act(0, { t: 'type', note: PLAN, at: 0, words: 'mk701z' }),
      act(0, { t: 'save' }),
      act(0, { t: 'type', note: PLAN, at: 1, words: 'mk702z' }),
      { t: 'crash', device: 0 },
      { t: 'launch', device: 0 },
      pass(0),
      settle,
    ])
    expect(report.failures).toEqual([])
    const plan = textOf(report, 'Plan.md')
    expect(plan).toContain('mk701z')
    expect(plan).not.toContain('mk702z')
  })
  test('a file changed by another program is folded in three ways', async () => {
    const report = await run([
      act(0, { t: 'edit-file', note: PLAN, at: 0.2, words: 'mk801z', cut: 0 }),
      pass(0),
      settle,
    ])
    expect(report.failures).toEqual([])
    expect(textOf(report, 'Plan.md')).toContain('mk801z')
  })
}
const SLOW: Faults = { drop: 0, duplicate: 0, lostReply: 0, delay: [10, 10] }
export function ownUnsent(run: (script: readonly Step[], faults: Faults) => Promise<Report>): void {
  const day = (device: number, words: string) => act(device, { t: 'append-day', name: '2026-09-30.md', words })
  test.each([3, 13, 19, 25])(
    "the day note deleted here %i ticks into a pass is never refilled with this device's day words",
    async (ticks) => {
      const report = await run(
        [
          day(1, 'mk1z'),
          pass(1),
          settle,
          pass(0),
          day(0, 'mk2z'),
          settle,
          pass(0),
          { t: 'wait', ticks },
          act(0, { t: 'delete', target: 0.3 }),
          settle,
          pass(0),
          settle,
          pass(1),
          settle,
        ],
        SLOW,
      )
      expect(report.failures).toEqual([])
    },
  )
  test('a day note moved into a new folder and deleted with it before either was sent goes with it', async () => {
    const report = await run(
      [
        day(1, 'mk1z'),
        pass(1),
        settle,
        pass(0),
        act(0, { t: 'mkdir', folder: null, name: 'Work' }),
        day(0, 'mk2z'),
        act(0, { t: 'move', target: 0.3, folder: 0 }),
        settle,
        act(0, { t: 'delete', target: 0 }),
        settle,
        pass(0),
        settle,
        pass(1),
        settle,
      ],
      SLOW,
    )
    expect(report.failures).toEqual([])
  })
  test('a folder deleted after a note in it whose delete is unsent keeps the words another device wrote there', async () => {
    const report = await run(
      [
        act(1, { t: 'mkdir', folder: null, name: 'Work' }),
        act(1, { t: 'move', target: 0.5, folder: 0 }),
        pass(1),
        settle,
        pass(0),
        settle,
        act(0, { t: 'type', note: PLAN, at: 0.5, words: 'mk1z' }),
        pass(0),
        settle,
        pass(1),
        { t: 'wait', ticks: 3 },
        act(1, { t: 'delete', target: 0.5 }),
        { t: 'wait', ticks: 30 },
        act(1, { t: 'delete', target: 0 }),
        settle,
        pass(1),
        settle,
        pass(0),
        settle,
      ],
      SLOW,
    )
    expect(report.failures).toEqual([])
    expect(markersIn(textOf(report, 'Plan.md'))).toContain('mk1z')
  })
  test('a note moved into a folder and deleted, both unsent, keeps the words it never pulled when the folder goes after the feed moved on (lxorb/orden-issues#2071)', async () => {
    const report = await run(
      [
        act(1, { t: 'mkdir', folder: null, name: 'Work' }),
        pass(1),
        settle,
        act(0, { t: 'type', note: PLAN, at: 0.5, words: 'mk1z' }),
        pass(0),
        settle,
        pass(1),
        { t: 'wait', ticks: 3 },
        act(1, { t: 'move', target: 0.5, folder: 0 }),
        act(1, { t: 'delete', target: 0.5 }),
        { t: 'wait', ticks: 30 },
        act(1, { t: 'delete', target: 0 }),
        settle,
        pass(1),
        settle,
        pass(0),
        settle,
      ],
      SLOW,
    )
    expect(report.failures).toEqual([])
    expect(markersIn(textOf(report, 'Plan.md'))).toContain('mk1z')
  })
  test.each([19, 25])(
    'a note moved into a new folder, deleted, then the folder too, all before a pass %i ticks in ends, keeps the words it never pulled (lxorb/orden-issues#2065)',
    async (ticks) => {
      const report = await run(
        [
          act(0, { t: 'type', note: PLAN, at: 0.5, words: 'mk1z' }),
          pass(0),
          settle,
          pass(1),
          { t: 'wait', ticks },
          act(1, { t: 'mkdir', folder: null, name: 'Work' }),
          act(1, { t: 'move', target: 0.5, folder: 0 }),
          act(1, { t: 'delete', target: 0.5 }),
          act(1, { t: 'delete', target: 0 }),
          settle,
          pass(1),
          settle,
          pass(0),
          settle,
        ],
        SLOW,
      )
      expect(report.failures).toEqual([])
      expect(markersIn(textOf(report, 'Plan.md'))).toContain('mk1z')
    },
  )
}
