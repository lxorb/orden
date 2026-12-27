import { Session } from 'node:inspector'

const LEAST_ROUNDS = 3
const MOST_ROUNDS = 12
const LEAST_MS = 4
export const GROWS_AT_MOST = 12
function threadMs(): () => number {
  const now = () => {
    process.cpuUsage()
    const { user, system } = process.threadCpuUsage()
    return (user + system) / 1000
  }
  const started = now()
  return () => now() - started
}
function callsMade(): () => number {
  const session = new Session()
  session.connect()
  session.post('Profiler.enable')
  session.post('Profiler.startPreciseCoverage', { callCount: true, detailed: false })
  return () => {
    let made = 0
    session.post('Profiler.takePreciseCoverage', (_error, { result }) => {
      for (const { functions } of result)
        for (const { ranges } of functions) for (const { count } of ranges) made += count
    })
    session.post('Profiler.stopPreciseCoverage')
    session.disconnect()
    return made
  }
}
interface Measured {
  (run: () => Promise<unknown>): Promise<number>
  (run: () => unknown): number
}
function measuredBy(start: () => () => number): Measured {
  function measured(run: () => Promise<unknown>): Promise<number>
  function measured(run: () => unknown): number
  function measured(run: () => unknown): number | Promise<number> {
    const read = start()
    const ran = run()
    return ran instanceof Promise ? ran.then(read) : read()
  }
  return measured
}
export const spent = measuredBy(threadMs)
export const calls = measuredBy(callsMade)
class Ratio {
  private round = 0
  private small = Infinity
  private large = Infinity
  settled(small: number, large: number): boolean {
    this.round++
    this.small = Math.min(this.small, small)
    this.large = Math.min(this.large, large)
    return this.round === MOST_ROUNDS || (this.round >= LEAST_ROUNDS && this.value < GROWS_AT_MOST)
  }
  get value(): number {
    return this.large / Math.max(this.small, 0.01)
  }
}
export function measuredGrowth(measure: (size: number) => number, size: number, times = 4): number {
  const small = () => {
    let took = 0
    for (let one = 0; one < times; one++) took += measure(size)
    return took / times
  }
  small()
  measure(size * times)
  const ratio = new Ratio()
  while (!ratio.settled(small(), measure(size * times)));
  return ratio.value
}
export async function awaitedGrowth(measure: (size: number) => Promise<number>, size: number): Promise<number> {
  await measure(size)
  const ratio = new Ratio()
  while (!ratio.settled(await measure(size), await measure(size * 4)));
  return ratio.value
}
function repeated(run: () => unknown, count: number): number {
  return spent(() => {
    for (let one = 0; one < count; one++) run()
  })
}
export function growth(run: (size: number) => unknown, size: number, times = 4): number {
  let count = 1
  while (count < 1024 && repeated(() => run(size), count) < LEAST_MS) count *= 2
  return measuredGrowth((one) => repeated(() => run(one), count), size, times)
}
export function linearly<T>(run: (size: number) => T, size: number): T {
  let result: T | undefined
  const ratio = growth((one) => (result = run(Math.ceil(one / 4))), size)
  if (ratio >= GROWS_AT_MOST) {
    throw new Error(`four times as much took ${ratio.toFixed(1)} times as long`)
  }
  return result as T
}
const MARKS = [
  '*',
  '**',
  '_',
  '~',
  '~~',
  '=',
  '==',
  '^',
  '`',
  '``',
  '$',
  '$$',
  '%%',
  '\\',
  '|',
  '!',
  '#',
  ':',
  '&',
].concat(
  ['[', '[[', ']', '](', '[^', '![', '(', ')', '<', '</', '<?', '<!', '<!A', '<!--', '-->', '<![CDATA[', '>', '\n'],
  [
    ' ',
    '\t',
    '-',
    '.',
    '@',
    '<b></b>',
    '<sup></sup>',
    'www.',
    'www.a.b',
    'https://a.b/',
    'm@a.b',
    '<!-- orden:widths ',
  ],
)
const SLOW_MS = 12
export function readsLongLines(read: (line: string) => unknown): void {
  for (const mark of MARKS) {
    for (const unit of [
      mark,
      `${mark}a`,
      `${mark} `,
      `a${mark}\n`,
      `${mark}<`,
      `${mark}\``,
      `-${mark}a_`,
      `[${mark}/`,
    ]) {
      const line = (length: number) => `x${unit.repeat(Math.ceil(length / unit.length))}y`
      if (spent(() => read(line(20_000))) > SLOW_MS) linearly((length) => read(line(length)), 20_000)
    }
  }
}
