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
describe('renames, moves, deletes and undos in a row while the other device writes in the same notes', () => {
  const typed = (device: number, note: number, words: string) => act(device, { t: 'type', note, at: 0.5, words })
  const restoreEvery = NOTES.map((one) => act(0, { t: 'restore', id: one.id }))
  test.each([1, 2, 3, 4, 5, 6, 7, 8])('seed %i keeps every note, every word and one name for each', async (seed) => {
    const script: Step[] = [
      ...ready,
      typed(1, 0, 'mk601z'),
      typed(1, 0.5, 'mk602z'),
      pass(1),
      act(0, { t: 'rename', target: 0, name: 'First.md' }),
      act(0, { t: 'rename', target: 0, name: 'Second.md' }),
      typed(1, 0.25, 'mk603z'),
      act(0, { t: 'rename', target: 0, name: 'Third.md' }),
      act(0, { t: 'mkdir', folder: null, name: 'Box' }),
      pass(0),
      act(0, { t: 'move', target: 0.3, folder: 0 }),
      act(0, { t: 'move', target: 0.7, folder: 0 }),
      pass(1),
      act(0, { t: 'delete', target: 0.5 }),
      act(0, { t: 'delete', target: 0.9 }),
      typed(1, 0.9, 'mk604z'),
      { t: 'wait', ticks: seed },
      ...restoreEvery,
      typed(1, 0.1, 'mk605z'),
      ...after,
      ...after,
    ]
    const report = await run(seed, script, ROUGH)
    expect(report.failures).toEqual([])
    const named = report.account.entries.filter((one) => one.kind !== 'folder').map((one) => one.name)
    expect(new Set(named).size).toBe(named.length)
    expect(named.filter((one) => one === 'Third.md')).toHaveLength(1)
    const texts = Object.values(report.account.texts).join('\n')
    for (const note of NOTES) expect(texts, note.id).toContain(`Words mk9${note.id.slice(1).padStart(2, '0')}z`)
  })
})
describe('a delete the account refuses for an edit made elsewhere, and the undo of it (lxorb/orden-issues#1957)', () => {
  const edited = (device: number) => act(device, { t: 'type', note: 0.5, at: 0.5, words: 'mk801z' })
  const refused = (report: Report) => {
    expect(report.failures).toEqual([])
    const named = report.account.entries.map((one) => one.name)
    expect(named.filter((one) => one.startsWith('Note 5'))).toEqual(['Note 5.md'])
    const five = report.account.entries.find((one) => one.name === 'Note 5.md')
    const text = report.account.texts[five?.id ?? ''] ?? ''
    expect(text).toContain('Words mk905z')
    expect(text).toContain('mk801z')
    for (const device of devices) {
      const paths = [...device.disk.files.keys()].filter((one) => one.includes('Note 5'))
      expect(
        paths.map((one) => one.split('/').pop()),
        device.id,
      ).toEqual(['Note 5.md'])
    }
  }
  const head: Step[] = [...ready, edited(1), pass(1), settle]
  test('undone once sync has brought the note back is one note under its own name', async () => {
    const script = [...head, act(0, { t: 'delete', target: 0.5 }), pass(0), settle, act(0, { t: 'restore', id: 'n5' })]
    refused(await run(7, [...script, ...after]))
  })
  test('undone while the refused delete is on its way is one note under its own name', async () => {
    const script = [...head, act(0, { t: 'delete', target: 0.5 }), pass(0), act(0, { t: 'restore', id: 'n5' })]
    refused(await run(7, [...script, ...after]))
  })
  test.each([1, 2, 3, 4, 5, 6])('seed %i, the network rough, is one note under its own name', async (seed) => {
    const script = [
      ...head,
      act(0, { t: 'delete', target: 0.5 }),
      pass(0),
      { t: 'wait', ticks: seed * 2 } as const,
      act(0, { t: 'restore', id: 'n5' }),
    ]
    refused(await run(seed, [...script, ...after, ...after], ROUGH))
  })
})
