import { expect, test } from 'vitest'
import { Clock, ReferenceAccount, SEEDED } from '@orden/sync-core/sim'
import { type FreshDevice, freshDevice } from '../test/sim-device'
import { MINE } from './docs'
import { firstPass } from './migrate'
import { turn } from './kinds'

const at = (one: FreshDevice) => `${one.space().row.root}/Plan.md`
const files = (one: FreshDevice) => one.disk.files.get(at(one)) ?? ''
async function two() {
  const account = new ReferenceAccount(new Clock(), SEEDED)
  const here = await freshDevice(account, 'here')
  const there = await freshDevice(account, 'there')
  for (const one of [here, there]) {
    expect(await firstPass(one.engine.core, one.space(), null)).toBe(true)
    await one.engine.pass('sim')
  }
  return { here, there }
}
async function writes(one: FreshDevice, change: (words: string) => string, saves: boolean) {
  const id = one.space().knownAt('Plan.md')?.id ?? ''
  const words = await one.engine.core.use(async () => {
    const doc = await one.engine.core.doc(id)
    const before = doc?.text() ?? ''
    doc?.write((live) => turn('words', live, before, change(before), MINE))
    doc?.flush()
    return change(before)
  })
  if (!saves) await one.engine.pass('sim')
  else if ((await one.engine.landing(id, files(one), words)) === 'go') await one.disk.typed(at(one), words)
}
const STEPS = ['here types', 'here saves', 'there types', 'late', 'on time', 'undo'] as const
type Step = (typeof STEPS)[number]
const runs = (length: number): Step[][] =>
  length ? runs(length - 1).flatMap((run) => STEPS.map((step) => [...run, step])) : [[]]
const LONGER: Step[][] = [
  ['here types', 'there types', 'here types', 'on time'],
  ['here types', 'here saves', 'there types', 'here types', 'on time'],
  ['there types', 'there types', 'undo', 'here types', 'here types', 'late'],
]

async function ran(run: readonly Step[]) {
  const { here, there } = await two()
  const made = [files(there)]
  const own = [files(here)]
  const typed: string[] = []
  for (const [nth, step] of run.entries()) {
    if (step.endsWith('types') || step === 'here saves') {
      typed.push(`word${nth}`)
      const saves = step === 'here saves'
      await writes(step === 'there types' ? there : here, (words) => `${words}word${nth}\n`, saves)
      if (saves) await here.engine.foreign(at(here))
    } else {
      const theirs = { late: made.at(-2), 'on time': made.at(-1), undo: own.at(-2) }[step as 'late']
      await here.disk.typed(at(here), theirs ?? own.at(-2) ?? '')
      await here.engine.foreign(at(here))
    }
    if (files(here) !== own.at(-1)) own.push(files(here))
    if (files(there) !== made.at(-1)) made.push(files(there))
  }
  for (let round = 0; round < 3; round++) for (const one of [here, there]) await one.engine.pass('sim')
  const kept = [...here.disk.kept, ...there.disk.kept].map(({ text }) => text).join('')
  return { here, there, typed, kept }
}
test('a file another program brought late or on time takes no word that no version holds (lxorb/orden-issues#3028)', async () => {
  for (const run of [...runs(Number(process.env.LATE_STEPS ?? 3)), ...LONGER]) {
    const { here, there, typed, kept } = await ran(run)
    const said = run.join(', ')
    expect(files(here), said).toBe(files(there))
    for (const word of typed) {
      expect(files(here).split(word).length - 1, `${word}: ${said}`).toBeLessThanOrEqual(1)
      expect(files(here) + kept, said).toContain(word)
    }
  }
}, 600_000)
test('an older version laid back is what the note says, and the version before it is kept (lxorb/orden-issues#3205)', async () => {
  const { here, there } = await two()
  const old = files(here)
  await writes(here, (words) => `${words}typed since\n`, false)
  const since = files(here)
  await here.disk.typed(at(here), old)
  await here.engine.foreign(at(here))
  for (const one of [here, there]) await one.engine.pass('sim')
  expect([files(here), files(there)]).toEqual([old, old])
  expect(here.disk.kept.map(({ text }) => text)).toContain(since)
})
test('a word taken out again does not come back with a file written on top of an earlier save', async () => {
  const { here } = await two()
  const start = files(here)
  await writes(here, (words) => `${words}passing\n`, true)
  await writes(here, () => start, true)
  await here.disk.typed(at(here), `${start}passing\nadded\n`)
  await here.engine.foreign(at(here))
  expect(files(here)).toBe(`${start}added\n`)
})
