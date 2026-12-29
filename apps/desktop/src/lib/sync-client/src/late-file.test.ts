import { expect, test } from 'vitest'
import { Clock, ReferenceAccount, SEEDED } from '@orden/sync-core/sim'
import { type FreshDevice, freshDevice } from '../test/sim-device'
import { MINE } from './docs'
import { firstPass } from './migrate'
import { turn } from './kinds'

const at = (one: FreshDevice) => `${one.space().row.root}/Plan.md`
const files = (one: FreshDevice) => one.disk.files.get(at(one)) ?? ''
async function two(reach?: (route: string) => null | undefined) {
  const account = new ReferenceAccount(new Clock(), SEEDED)
  const here = await freshDevice(account, 'here', {}, reach)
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
const DELETED = [
  'there types',
  'here syncs',
  'here hears',
  'here cannot write',
  'here types',
  'here saves',
  'here saves unread',
] as const
type Before = (typeof DELETED)[number]
const orders = (length: number): Before[][] =>
  length ? [[], ...orders(length - 1).flatMap((run) => DELETED.map((step) => [step, ...run]))] : [[]]
async function deleted(run: readonly Before[], open: boolean) {
  let pulls = true
  const { here, there } = await two((route) => (pulls || route !== 'pull' ? undefined : null))
  const id = here.space().knownAt('Plan.md')?.id ?? ''
  if (open) await here.engine.hold(id)
  const types = (one: FreshDevice, word: string) =>
    one.engine.core.use(async () => {
      const doc = await one.engine.core.doc(id)
      const before = doc?.text() ?? ''
      if (word) doc?.write((live) => turn('words', live, before, `${before}${word}\n`, MINE))
      doc?.flush()
      return doc?.text() ?? ''
    })
  const saves = async (step: Before) => {
    const words = await types(here, '')
    if ((await here.engine.landing(id, files(here), words)) === 'go') await here.disk.typed(at(here), words)
    if (step === 'here saves') await here.engine.foreign(at(here))
  }
  const { disk } = here
  const write = disk.write.bind(disk)
  const theirs: string[] = []
  for (const [nth, step] of run.entries()) {
    if (step === 'here types') await types(here, `here${nth}`)
    else if (step === 'here saves' || step === 'here saves unread') await saves(step)
    else if (step === 'there types') {
      theirs.push(`there${nth}`)
      await types(there, `there${nth}`)
      await there.engine.pass('sim')
    } else {
      pulls = step !== 'here hears'
      if (step === 'here cannot write') disk.write = () => Promise.reject(new Error('the disk is full'))
      await here.engine.pass('sim')
      disk.write = write
      pulls = true
    }
  }
  const shown = files(here)
  await here.engine.removing(at(here), () => disk.remove(at(here)))
  if (open) await here.engine.letGo(id)
  for (let round = 0; round < 3; round++) for (const one of [there, here]) await one.engine.pass('sim')
  return { theirs, shown, left: [here, there].map((one) => one.disk.files.get(at(one))) }
}
test.each([
  ['closed', false],
  ['open in an editor', true],
])(
  'a note deleted while its words are on their way is gone if its file showed all the words of others, and stays with them otherwise, %s (lxorb/orden-issues#2499)',
  async (_, open) => {
    const longer: Before[] = ['there types', 'here syncs', 'here saves', 'here types']
    for (const run of [...orders(Number(process.env.DELETE_STEPS ?? 3)), longer]) {
      const { theirs, shown, left } = await deleted(run, open)
      const all = theirs.every((word) => shown.includes(word))
      const wanted = all ? undefined : expect.stringMatching(theirs.map((word) => `(?=[^]*${word})`).join(''))
      expect(left, run.join(', ')).toEqual([wanted, wanted])
    }
  },
)
