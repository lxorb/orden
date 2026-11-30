import { describe, expect, test } from 'vitest'
import { MemoryDisk } from './memory-disk'
import { settleDisk } from './pass'
import { SpaceState } from './places'
import type { EntryRow } from './store'

const ROOT = '/r'
function row(id: string, kind: string, parent: string | null, name: string, local: string): EntryRow {
  const at = { file_key: null, written_hash: null, mtime: null, size: null, deleted: false }
  return { id, space_id: 's', kind, parent, name, local_path: local, seq: 1, ...at }
}
function setUp(rows: EntryRow[], files: Record<string, string>) {
  const disk = new MemoryDisk()
  disk.folders.add(ROOT)
  for (const [path, text] of Object.entries(files)) void disk.write(`${ROOT}/${path}`, text)
  const move = disk.move.bind(disk)
  disk.move = async (from: string, to: string) => {
    if (!(await disk.exists(from))) throw new Error('nothing to rename')
    return move(from, to)
  }
  const space = new SpaceState({ space_id: 's', root: ROOT, cursor: 9, role: 'owner', store: null }, rows, [], 'd', {
    platform: 'linux',
    foldsCase: false,
  } as never)
  const texts = new Map(rows.map((one) => [one.id, `# ${one.name}\n`]))
  const core = {
    hasPending: () => false,
    isHeld: () => false,
    pinned: new Set<string>(),
    unwrittenFor: new Map(),
    touched: new Set<string>(),
    inHand: new Map<string, number>(),
    forgetChanges: () => [],
    entryChanges: () => [],
    doc: (id: string) => Promise.resolve(texts.has(id) ? { text: () => texts.get(id) } : null),
    commit: () => Promise.resolve(),
    events: {},
    world: {
      disk,
      join: (root: string, path: string) => `${root}/${path}`,
      digest: (text: string) => Promise.resolve(`#${text}`),
    },
  }
  return { disk, space, core }
}
describe('a rename heard while its note is already gone from this disk (lxorb/orden-issues#1941)', () => {
  test('stops nothing: the note is written again at its new name from what sync holds', async () => {
    const note = row('n', 'note', null, 'New.md', 'Old.md')
    const { disk, space, core } = setUp([note], {})
    await settleDisk(core as never, space, true)
    expect(note.local_path).toBe('New.md')
    expect(disk.files.get(`${ROOT}/New.md`)).toBe('# New.md\n')
    expect(disk.files.has(`${ROOT}/Old.md`)).toBe(false)
  })
  test('a gone folder comes back at its new name with its notes, and a note still there still moves', async () => {
    const folder = row('f', 'folder', null, 'After', 'Before')
    const inside = row('i', 'note', 'f', 'in.md', 'Before/in.md')
    const other = row('o', 'note', null, 'Moved.md', 'Here.md')
    const { disk, space, core } = setUp([folder, inside, other], { 'Here.md': 'kept\n' })
    await settleDisk(core as never, space, true)
    expect([folder.local_path, inside.local_path, other.local_path]).toEqual(['After', 'After/in.md', 'Moved.md'])
    expect(disk.files.get(`${ROOT}/After/in.md`)).toBe('# in.md\n')
    expect(disk.files.get(`${ROOT}/Moved.md`)).toBe('kept\n')
  })
  test('a delete heard for a note already gone from this disk is done, not an error', async () => {
    const note = row('n', 'note', null, 'Gone.md', 'Gone.md')
    note.deleted = true
    const { disk, space, core } = setUp([note], {})
    let there = true
    disk.exists = () => Promise.resolve(there)
    disk.remove = (path: string) => {
      there = false
      return Promise.reject(new Error(`nothing is at ${path}`))
    }
    await settleDisk(core as never, space, true)
    expect(note.local_path).toBe('')
  })
})
