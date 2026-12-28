import { describe, expect, test } from 'vitest'
import { MemoryDisk } from './memory-disk'
import { settleDisk } from './pass'
import { SpaceState } from './places'
import type { EntryRow } from './store'
import { entryRow, spaceRow } from '../test/sim-device'

const ROOT = '/r'
function row(id: string, kind: string, parent: string | null, name: string, local: string): EntryRow {
  return entryRow({ id, kind, parent, name, local_path: local })
}
function setUp(rows: EntryRow[], files: Record<string, string>) {
  const disk = new MemoryDisk()
  disk.folders.add(ROOT)
  for (const [path, text] of Object.entries(files)) void disk.typed(`${ROOT}/${path}`, text)
  const move = disk.move.bind(disk)
  disk.move = async (from: string, to: string) => {
    if (!(await disk.exists(from))) throw new Error('nothing to rename')
    return move(from, to)
  }
  const space = new SpaceState(spaceRow('s', ROOT, 9), rows, [], 'd', {
    platform: 'linux',
    foldsCase: false,
    disk,
    join: (root: string, path: string) => `${root}/${path}`,
  } as never)
  const texts = new Map(rows.map((one) => [one.id, `# ${one.name}\n`]))
  const core = {
    hasPending: () => false,
    isHeld: () => false,
    pinned: new Set<string>(),
    asked: new Set<string>(),
    unwrittenFor: new Map(),
    touched: new Set<string>(),
    inHand: new Map<string, number>(),
    handOn: () => false,
    forget: () => undefined,
    landed: () => undefined,
    doc: (id: string) =>
      Promise.resolve(texts.has(id) ? { says: () => ({ text: texts.get(id), digest: null }) } : null),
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
    const note = { ...row('n', 'note', null, 'Gone.md', 'Gone.md'), deleted: true }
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
describe('a rename heard after its note already reached the new name on this disk (lxorb/orden-issues#1869)', () => {
  test('takes the note where it stands, without moving onto it or throwing', async () => {
    const note = row('n', 'note', null, 'New.md', 'Old.md')
    const { disk, space, core } = setUp([note], { 'New.md': '# New.md\n' })
    disk.move = async (from: string) => {
      if (await disk.exists(`${ROOT}/New.md`)) throw new Error('something already lives there')
      throw new Error(`nothing to rename at ${from}`)
    }
    await settleDisk(core as never, space, true)
    expect(note.local_path).toBe('New.md')
    expect([...disk.files]).toEqual([[`${ROOT}/New.md`, '# New.md\n']])
  })
  test('a file of its own at the new name stays and the note keeps its place', async () => {
    const note = row('n', 'note', null, 'New.md', 'Old.md')
    const { disk, space, core } = setUp([note], { 'Old.md': 'mine\n', 'New.md': 'other\n' })
    await settleDisk(core as never, space, true)
    expect(note.local_path).toBe('Old.md')
    expect(disk.files.get(`${ROOT}/New.md`)).toBe('other\n')
  })
})
describe('a rename settled twice at once, or while the person renames the note (lxorb/orden-issues#1869)', () => {
  function slowMoves(disk: MemoryDisk) {
    const move = disk.move.bind(disk)
    const moves: string[] = []
    disk.move = async (from: string, to: string) => {
      moves.push(`${from} > ${to}`)
      await Promise.resolve()
      if (await disk.exists(to)) throw new Error('something already lives there')
      if (!(await disk.exists(from))) throw new Error('nothing to rename')
      await move(from, to)
      for (let at = 0; at < 20; at += 1) await Promise.resolve()
    }
    return moves
  }
  test('a note and a folder are each moved once, and no note inside loses its place', async () => {
    const note = row('n', 'note', null, 'New.md', 'Old.md')
    const folder = row('f', 'folder', null, 'After', 'Before')
    const inside = row('i', 'note', 'f', 'in.md', 'Before/in.md')
    const { disk, space, core } = setUp([note, folder, inside], { 'Old.md': 'mine\n', 'Before/in.md': 'typed\n' })
    const moves = slowMoves(disk)
    await Promise.all([1, 2, 3].map(() => settleDisk(core as never, space, true)))
    expect([note.local_path, folder.local_path, inside.local_path]).toEqual(['New.md', 'After', 'After/in.md'])
    expect(moves.sort()).toEqual(['/r/Before > /r/After', '/r/Old.md > /r/New.md'])
    expect([...disk.files].sort()).toEqual([
      ['/r/After/in.md', 'typed\n'],
      ['/r/New.md', 'mine\n'],
    ])
  })
  test('a note the person takes elsewhere while settling moves it keeps the place they gave it', async () => {
    const note = row('n', 'note', null, 'New.md', 'Old.md')
    const { disk, space, core } = setUp([note], { 'Old.md': 'mine\n' })
    const move = disk.move.bind(disk)
    disk.move = async (from: string) => {
      core.inHand.set('n', 1)
      await move(from, `${ROOT}/Theirs.md`)
      space.put(note, { local_path: 'Theirs.md' })
      throw new Error('nothing to rename')
    }
    await settleDisk(core as never, space, true)
    expect(note.local_path).toBe('Theirs.md')
    expect([...disk.files]).toEqual([['/r/Theirs.md', 'mine\n']])
  })
})
