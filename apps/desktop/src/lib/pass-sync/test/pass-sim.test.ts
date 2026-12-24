import { expect, test } from 'vitest'
import { judged, placesOn } from './judge'
import { planOf, Run, type Step } from './run'
import type { Person } from './world'

const [FROM = 1, TO = FROM] = (process.env.PASS_SEEDS ?? '1-6').split('-').map(Number)
const STEPS = Number(process.env.PASS_STEPS ?? 60)
const at = (file: string) => new URL(`../../../../../../services/sync/test/${file}`, import.meta.url).href
interface Fakes {
  testEnv: () => ConstructorParameters<typeof Run>[0]
  person: (env: unknown, email: string) => Promise<Omit<Person, 'passwords'>>
}
const { testEnv, person } = Object.assign(
  {},
  await import(/* @vite-ignore */ at('harness.ts')),
  await import(/* @vite-ignore */ at('pass-fakes.ts')),
) as Fakes
async function ran(seed: number, plan: readonly Step[]): Promise<{ faults: string[]; run: Run; places: string[] }> {
  const env = testEnv()
  const people: Person[] = []
  for (const name of ['ada', 'ben', 'cleo']) {
    people.push({
      ...(await person(env, `${name}@example.com`)),
      passwords: [`the password of ${name}`],
      recoveries: [],
    })
  }
  const run = new Run(env, people, seed)
  await run.start(seed % 3 === 0 ? [3] : [2, 1, 1])
  await run.share(seed % 3 === 0 ? [] : seed % 3 === 1 ? ['editor', 'manager'] : ['editor', 'viewer'])
  for (const step of plan) await run.step(step)
  const faults = await run
    .quiet()
    .then(() => judged(run))
    .catch((error: unknown) => [...run.faults, String(error)])
  const places = faults.length ? await placesOn(run) : []
  env.close()
  return { faults, run, places }
}
const TRIES = Number(process.env.PASS_TRIES ?? 5)
async function failing(seed: number, plan: readonly Step[], kind: RegExp, tries: number) {
  for (let at = 0; at < tries; at++) {
    const found = await ran(seed, plan)
    if (found.faults.some((one) => kind.test(one))) return found
  }
  return null
}
async function shrunk(seed: number, plan: readonly Step[], kind: RegExp): Promise<readonly Step[]> {
  let left = plan
  for (let size = Math.ceil(left.length / 2); size >= 1; size = Math.floor(size / 2)) {
    for (let from = 0; from < left.length;) {
      const some = [...left.slice(0, from), ...left.slice(from + size)]
      if (await failing(seed, some, kind, TRIES)) left = some
      else from += size
    }
  }
  return left
}
test.each(Array.from({ length: TO - FROM + 1 }, (_, one) => FROM + one))(
  'what people keep in Pass stays theirs, once and in its place, whatever is cut short: %i',
  async (seed) => {
    let plan: readonly Step[] = process.env.PASS_PLAN
      ? (JSON.parse(process.env.PASS_PLAN) as Step[])
      : planOf(seed, STEPS)
    let { faults, run, places } = await ran(seed, plan)
    for (let at = 1; at < Number(process.env.PASS_AGAIN ?? 1) && !faults.length; at++)
      ({ faults, run, places } = await ran(seed, plan))
    if (process.env.PASS_SHRINK) {
      const kind = new RegExp(process.env.PASS_SHRINK)
      const first = await failing(seed, plan, kind, TRIES * 4)
      if (!first) throw new Error('it did not fail again')
      plan = await shrunk(seed, plan, kind)
      ;({ faults, run, places } = (await failing(seed, plan, kind, TRIES * 6)) ?? first)
    }
    const told = [...run.log, '', ...run.world.heard, '', ...places, `plan ${JSON.stringify(plan)}`].join('\n')
    expect(faults, faults.length ? told : '').toEqual([])
  },
  1_800_000,
)
