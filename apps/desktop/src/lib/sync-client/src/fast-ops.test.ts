import { describe, expect, test } from 'vitest'
import { act, CALM, pass, ROUGH, type Report, settle, simulate, type Step } from '@orden/sync-core/sim'
import { EngineDevice } from '../test/sim-device'

const NOTES = Array.from({ length: 10 }, (_, at) => ({
  id: `n${String(at)}`,
  name: `Note ${String(at)}.md`,
  text: `# Note ${String(at)}\n\nWords mk9${String(at).padStart(2, '0')}z of this note.\n`,
}))
const deleteAll = NOTES.map(() => act(0, { t: 'delete', target: 0 }))
const restoreAll = (order: 'first' | 'last') =>
  (order === 'first' ? NOTES : [...NOTES].reverse()).map((one) => act(0, { t: 'restore', id: one.id }))
const devices: EngineDevice[] = []
function run(seed: number, script: readonly Step[], faults = CALM): Promise<Report> {
  devices.length = 0
  return simulate({
    seed,
    devices: 2,
    faults,
    seeded: NOTES,
    script,
    device: (id, clock, random, seeded) => {
      const device = new EngineDevice(id, clock, random, seeded)
      devices.push(device)
      return device
    },
  })
}
function allBack(report: Report) {
  expect(report.failures).toEqual([])
  for (const note of NOTES) {
    const entries = report.account.entries.filter((one) => one.name === note.name)
    expect(entries.length, note.id).toBe(1)
    expect(report.account.texts[entries[0]?.id ?? ''], note.id).toBe(note.text)
  }
  expect(report.account.entries.length).toBe(NOTES.length)
  for (const device of devices) {
    const files = [...device.disk.files.values()]
    for (const note of NOTES) expect(files, `${device.id} ${note.id}`).toContain(note.text)
  }
}
const ready: Step[] = [pass(0), pass(1), settle]
const after: Step[] = [pass(0), settle, pass(0), settle, pass(1), settle, pass(0), pass(1), settle]
describe('ten notes deleted at once and brought back at once (lxorb/orden-issues#1957)', () => {
  test('all ten come back here, on the account and on the other device, with their words', async () => {
    allBack(await run(7, [...ready, ...deleteAll, ...restoreAll('last'), ...after]))
  })
  test('the same while the deletes are already on their way', async () => {
    allBack(await run(7, [...ready, ...deleteAll, pass(0), ...restoreAll('last'), ...after]))
  })
  test('the same once the deletes have landed', async () => {
    allBack(await run(7, [...ready, ...deleteAll, pass(0), settle, ...restoreAll('first'), ...after]))
  })
  test.each([1, 2, 3, 4, 5, 6, 7, 8])(
    'seed %i, the network rough, a pass in the middle of the deletes',
    async (seed) => {
      const script = [
        ...ready,
        ...deleteAll.slice(0, 4),
        pass(0),
        ...deleteAll.slice(4),
        { t: 'wait', ticks: seed } as const,
        ...restoreAll(seed % 2 ? 'last' : 'first'),
        ...after,
        ...after,
      ]
      allBack(await run(seed, script, ROUGH))
    },
  )
})
