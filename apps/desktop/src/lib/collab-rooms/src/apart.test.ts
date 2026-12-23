import '../../no-workspace-ports'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { conflictPath } from '@orden/markdown/paths'
import { disk as drive, machine } from '../../../../test/machine'
import { apart } from './apart'
import { record } from '../../sync-mirror/src/api'

const { files: disk, sent } = drive
vi.mock('../../platform/src/tauri', (original) => machine(original, { platform: () => 'linux' }))
const NOTE = { path: '/Two hands/Plan.md', id: 'n1', version: 7 }
const THEIRS = '# Plan\n\nwhat the room holds\n'
describe('a device and the room that each wrote while apart', () => {
  beforeEach(() => {
    drive.reset()
    drive.folders.add('/Two hands')
    record.forgetEverything()
  })
  test("keeps the room's copy beside the note and then offers its own", async () => {
    expect(await apart('both', NOTE, THEIRS)).toBe('offer')
    expect([...disk]).toEqual([[conflictPath(NOTE.path), THEIRS]])
    expect(record.clashes).toEqual([])
  })
  test("keeps each of three rooms' copies on one day, past a file of the same name that will not read (lxorb/orden-issues#2492)", async () => {
    disk.set(conflictPath(NOTE.path), 'no words')
    drive.unreadable.add(conflictPath(NOTE.path))
    const copies = ['one\n', 'two\n', 'three\n']
    for (const words of [...copies, 'three\n']) expect(await apart('both', NOTE, words)).toBe('offer')
    expect([...disk.values()]).toEqual(['no words', ...copies])
  })
  test('lets the later copy stand for the rule that says so', async () => {
    expect(await apart('newest', NOTE, THEIRS)).toBe('take')
    expect(sent).toEqual([])
    expect(record.clashes).toEqual([])
  })
  test('writes nothing at all and says so in the pane for the rule that asks', async () => {
    expect(await apart('ask', NOTE, THEIRS)).toBe('wait')
    expect(sent).toEqual([])
    expect(record.clashes).toEqual([expect.objectContaining({ path: NOTE.path, id: 'n1', version: 7, theirs: THEIRS })])
  })
  test('keeps the note out of a push while its clash waits', async () => {
    await apart('ask', NOTE, THEIRS)
    expect(record.held.has(NOTE.path)).toBe(true)
  })
})
