import { Session } from 'node:inspector'

const session = new Session()
session.connect()
session.post('Profiler.enable')
session.post('Profiler.startPreciseCoverage', { callCount: true, detailed: true })
function blocksRun(): number {
  let made = 0
  session.post('Profiler.takePreciseCoverage', (_error, { result }) => {
    for (const { functions } of result)
      for (const { ranges } of functions) for (const { count } of ranges) made += count
  })
  return made
}
type Read = (this: { length?: number; size: number }, ...of: unknown[]) => unknown
const { iterator } = Symbol
const READS = [
  ...['includes', 'indexOf', 'lastIndexOf', 'slice', 'concat', iterator].map(
    (name) => [Array.prototype, name] as const,
  ),
  [Set.prototype, iterator] as const,
  [Map.prototype, iterator] as const,
]
function steps(run: () => unknown): number {
  let read = 0
  const were = READS.map(([on, name]) => {
    const was = Object.getOwnPropertyDescriptor(on, name) as { value: Read }
    const value: Read = function (...of) {
      const made = was.value.apply(this, of)
      read += Array.isArray(made) ? made.length : (this.length ?? this.size)
      return made
    }
    Object.defineProperty(on, name, { ...was, value })
    return () => Object.defineProperty(on, name, was)
  })
  blocksRun()
  run()
  for (const back of were) back()
  return read + blocksRun()
}
export function linearSteps(run: (size: number) => unknown, size: number): void {
  const [small, large] = [steps(() => run(size / 4)), steps(() => run(size))]
  if (large > small * 6) throw new Error(`four times as much took ${(large / small).toFixed(1)} times as many steps`)
}
