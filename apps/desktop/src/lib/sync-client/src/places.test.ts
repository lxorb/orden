import { describe, expect, test, vi } from 'vitest'
import { MemoryDisk } from './memory-disk'
import { hiddenPath, SpaceState } from './places'
import { settle } from './settle'
import type { Op } from '@orden/sync-core'
import { entryRow, spaceRow } from '../test/sim-device'

const row = (id: string, kind: string, parent: string | null, name: string, local: string) =>
  entryRow({ id, kind, parent, name, local_path: local })
type EntryRow = ReturnType<typeof row>
const looks =
  (disk: MemoryDisk, root = '/r') =>
  (one: EntryRow | string) =>
    disk.look(`${root}/${typeof one === 'string' ? one : one.local_path}`)
describe('a folder renamed while a note was moved into it', () => {
  test.each(['the note first', 'the folder first'])(
    'goes to its new name whole, with the note in it, listed %s',
    async (order) => {
      const disk = new MemoryDisk()
      disk.folders.add('/r')
      disk.folders.add('/r/B')
      disk.files.set('/r/B/in.md', 'x')
      disk.files.set('/r/N.md', 'n')
      const folder = row('X', 'folder', null, 'A', 'B')
      const inside = row('I', 'note', 'X', 'in.md', 'B/in.md')
      const note = row('N', 'note', 'X', 'N.md', 'N.md')
      const entries = order === 'the note first' ? [note, folder, inside] : [folder, note, inside]
      const space = new SpaceState(spaceRow('s', '/r', 9), entries, [], 'd', {
        platform: 'linux',
        foldsCase: true,
        disk,
        join: (a: string, b: string) => `${a}/${b}`,
      } as never)
      const how = {
        keeps: () => false,
        judged: looks(disk),
        forget: () => undefined,
      }
      await settle(space, how)
      expect([folder.local_path, note.local_path, inside.local_path]).toEqual(['A', 'A/N.md', 'A/in.md'])
      expect(disk.folders.has('/r/B')).toBe(false)
      expect([...disk.files.keys()].sort()).toEqual(['/r/A/N.md', '/r/A/in.md'])
    },
  )
})
describe('a folder moved into a new folder that took its old name', () => {
  test('steps aside first, and both end where they are wanted', async () => {
    const disk = new MemoryDisk()
    disk.folders.add('/r')
    disk.folders.add('/r/Projects')
    disk.files.set('/r/Projects/plan.md', 'p')
    const real = disk.move.bind(disk)
    disk.move = (from: string, to: string) => {
      if (to.startsWith(`${from}/`)) throw new Error(`${from} cannot go inside itself`)
      return real(from, to)
    }
    const fresh = row('P', 'folder', null, 'Projects', '')
    const old = row('O', 'folder', 'P', 'Old', 'Projects')
    const plan = row('N', 'note', 'O', 'plan.md', 'Projects/plan.md')
    const space = new SpaceState(spaceRow('s', '/r', 9), [fresh, old, plan], [], 'd', {
      platform: 'linux',
      foldsCase: true,
      disk,
      join: (a: string, b: string) => `${a}/${b}`,
    } as never)
    await settle(space, {
      keeps: () => false,
      judged: looks(disk),
      forget: () => undefined,
    })
    expect([fresh.local_path, old.local_path, plan.local_path]).toEqual([
      'Projects',
      'Projects/Old',
      'Projects/Old/plan.md',
    ])
    expect([...disk.files.keys()]).toEqual(['/r/Projects/Old/plan.md'])
    expect([...disk.folders].filter((one) => one.includes('(moving'))).toEqual([])
  })
})
describe('a move the disk refuses', () => {
  test('leaves that file where it is and settles the rest', async () => {
    const disk = new MemoryDisk()
    disk.folders.add('/r')
    disk.files.set('/r/X.pdf', 'p')
    disk.files.set('/r/a.md', 'a')
    const real = disk.move.bind(disk)
    disk.move = (from: string, to: string) => {
      if (from === '/r/X.pdf') throw new Error('/r/X.pages is already there')
      return real(from, to)
    }
    const pdf = row('P', 'file', null, 'X.pages.pdf', 'X.pdf')
    const note = row('N', 'note', null, 'b.md', 'a.md')
    const space = new SpaceState(spaceRow('s', '/r', 9), [pdf, note], [], 'd', {
      platform: 'linux',
      foldsCase: true,
      disk,
      join: (a: string, b: string) => `${a}/${b}`,
    } as never)
    await settle(space, {
      keeps: () => false,
      judged: looks(disk),
      forget: () => undefined,
    })
    expect([pdf.local_path, note.local_path]).toEqual(['X.pdf', 'b.md'])
    expect([...disk.files.keys()].sort()).toEqual(['/r/X.pdf', '/r/b.md'])
  })
})
describe('a delete or a new folder the disk refuses', () => {
  test('leaves that file where it is and settles the rest', async () => {
    const disk = new MemoryDisk()
    disk.folders.add('/r')
    disk.files.set('/r/X.pdf', 'p')
    disk.files.set('/r/a.md', 'a')
    const real = disk.remove.bind(disk)
    disk.remove = (path: string) => {
      if (path === '/r/X.pdf') throw new Error('/r/X.pdf is open in another program')
      return real(path)
    }
    const pdf = { ...row('P', 'file', null, 'X.pdf', 'X.pdf'), deleted: true }
    const note = row('N', 'note', null, 'b.md', 'a.md')
    const forgotten: string[] = []
    const space = new SpaceState(spaceRow('s', '/r', 9), [pdf, note], [], 'd', {
      platform: 'linux',
      foldsCase: true,
      disk,
      join: (a: string, b: string) => `${a}/${b}`,
    } as never)
    await settle(space, {
      keeps: () => false,
      judged: looks(disk),
      forget: (id) => forgotten.push(id),
    })
    expect([pdf.local_path, note.local_path]).toEqual(['X.pdf', 'b.md'])
    expect(forgotten).toEqual([])
    expect([...disk.files.keys()].sort()).toEqual(['/r/X.pdf', '/r/b.md'])
  })
  test('a folder it cannot make waits, with what goes in it, and the rest settles', async () => {
    const disk = new MemoryDisk()
    disk.folders.add('/r')
    disk.files.set('/r/a.md', 'a')
    disk.files.set('/r/c.md', 'c')
    const real = disk.mkdir.bind(disk)
    disk.mkdir = (path: string) => {
      if (path === '/r/F') throw new Error('/r/F may not be made')
      return real(path)
    }
    const folder = row('F', 'folder', null, 'F', '')
    const into = row('A', 'note', 'F', 'a.md', 'a.md')
    const other = row('C', 'note', null, 'd.md', 'c.md')
    const space = new SpaceState(spaceRow('s', '/r', 9), [folder, into, other], [], 'd', {
      platform: 'linux',
      foldsCase: true,
      disk,
      join: (a: string, b: string) => `${a}/${b}`,
    } as never)
    await settle(space, {
      keeps: () => false,
      judged: looks(disk),
      forget: () => undefined,
    })
    expect([folder.local_path, into.local_path, other.local_path]).toEqual(['', 'a.md', 'd.md'])
    expect([...disk.files.keys()].sort()).toEqual(['/r/a.md', '/r/d.md'])
  })
  test('a folder with a change under way in it waits for the next look, and the rest settles', async () => {
    const disk = new MemoryDisk()
    disk.folders.add('/r')
    disk.folders.add('/r/F')
    disk.files.set('/r/a.md', 'a')
    const folder = { ...row('F', 'folder', null, 'F', 'F'), deleted: true }
    const note = row('N', 'note', null, 'b.md', 'a.md')
    const space = new SpaceState(spaceRow('s', '/r', 9), [folder, note], [], 'd', {
      platform: 'linux',
      foldsCase: true,
      disk,
      join: (a: string, b: string) => `${a}/${b}`,
    } as never)
    const how = { keeps: () => false, judged: looks(disk), forget: () => undefined }
    let over: (is: undefined) => void = () => undefined
    const under = new Promise<undefined>((is) => (over = is))
    const change = space.changes('one', { t: 'make', to: 'F/New.md' }, () => under)
    await vi.waitFor(() => expect(space.doing.size).toBe(1))
    await settle(space, how)
    expect([folder.local_path, note.local_path]).toEqual(['F', 'b.md'])
    over(undefined)
    await change
    await settle(space, how)
    expect(folder.local_path).toBe('')
    expect(disk.folders.has('/r/F')).toBe(false)
  })
})
describe('a folder deleted on another device', () => {
  test('takes no file with it that was just put into a new folder at its place', async () => {
    const disk = new MemoryDisk()
    disk.folders.add('/r')
    disk.folders.add('/r/F')
    const gone = { ...row('X', 'folder', null, 'F', 'F'), deleted: true }
    const space = new SpaceState(spaceRow('s', '/r', 9), [gone], [], 'd', {
      platform: 'linux',
      foldsCase: true,
      disk,
      join: (a: string, b: string) => `${a}/${b}`,
    } as never)
    const [fresh, picture] = [row('Y', 'folder', null, 'F', 'F'), row('P', 'file', 'Y', 'P.png', 'F/P.png')]
    const rmdir = disk.rmdir.bind(disk)
    disk.rmdir = (path) => {
      if (!space.entries.has('P')) {
        disk.files.set('/r/F/P.png', 'mine')
        space.add(fresh)
        space.add(picture)
      }
      return rmdir(path)
    }
    const how = { keeps: () => false, judged: looks(disk), forget: () => undefined }
    await settle(space, how)
    expect(disk.files.get('/r/F/P.png')).toBe('mine')
    await settle(space, how)
    expect(disk.files.get('/r/F/P.png')).toBe('mine')
    expect([gone.local_path, fresh.local_path, picture.local_path]).toEqual(['', 'F', 'F/P.png'])
  })
  test('gives its place up to one spelled in other capitals, and a deleted note in it is forgotten', async () => {
    const disk = new MemoryDisk()
    for (const path of ['/r', '/r/work']) disk.folders.add(path)
    disk.files.set('/r/work/a.md', 'mine')
    const gone = [row('X', 'folder', null, 'Work', 'Work'), row('O', 'note', 'X', 'a.md', 'Work/a.md')]
    const here = [row('Y', 'folder', null, 'work', 'work'), row('N', 'note', 'Y', 'a.md', 'work/a.md')]
    const rows = [...gone.map((one) => ({ ...one, deleted: true })), ...here]
    const space = new SpaceState(spaceRow('s', '/r', 9), rows, [], 'd', {
      platform: 'windows',
      foldsCase: true,
      disk,
      join: (a: string, b: string) => `${a}/${b}`,
    } as never)
    const forget = vi.fn()
    await settle(space, { keeps: () => false, judged: looks(disk), forget })
    expect(disk.files.get('/r/work/a.md')).toBe('mine')
    expect(rows.map((one) => one.local_path)).toEqual(['', '', 'work', 'work/a.md'])
    expect(forget.mock.calls).toEqual([['O']])
  })
})
describe('a file waiting aside', () => {
  test.each([
    ['note', 'a.md', 'moving 1 a.md'],
    ['note', `${'long '.repeat(48)}name.md`, `moving 1 ${'long '.repeat(8).slice(-33)}name.md`],
    ['folder', 'v1.2', 'moving 1 v1.2'],
  ])('a %s, %s, has a short name in its own folder that a scan finds', async (kind, name, aside) => {
    const disk = new MemoryDisk()
    disk.folders.add('/r')
    if (kind === 'folder') disk.folders.add(`/r/${name}`)
    else disk.files.set(`/r/${name}`, 'mine')
    disk.files.set('/r/c.md', 'other')
    const [holder, mover] = [row('../../H', kind, null, 'c.md', name), row('E', 'note', null, name, 'c.md')]
    const space = new SpaceState(spaceRow('s', '/r', 9), [mover, holder], [], 'd', {
      platform: 'linux',
      foldsCase: false,
      disk,
      join: (a: string, b: string) => `${a}/${b}`,
    } as never)
    const move = vi.spyOn(disk, 'move')
    await settle(space, { keeps: () => false, judged: looks(disk), forget: () => undefined })
    expect(move.mock.calls[0]).toEqual([`/r/${name}`, `/r/${aside}`, kind === 'folder' ? 'folder' : 'file'])
    expect(hiddenPath(aside)).toBe(false)
    expect([holder.local_path, mover.local_path]).toEqual(['c.md', name])
  })
  test('does not walk every entry, so a sync of many notes is not slowed by each one', () => {
    const space = new SpaceState(
      spaceRow('s', '/r', 9),
      Array.from({ length: 2000 }, (_, at) => row(`e${String(at)}`, 'note', null, 'x.md', `Note ${String(at)}.md`)),
      [],
      'd',
      { platform: 'linux', foldsCase: true } as never,
    )
    const walks = vi.spyOn(space.entries, 'values')
    for (let at = 0; at < 2000; at++) {
      expect(space.knownAt(`note ${String(at)}.MD`)?.id).toBe(`e${String(at)}`)
      const entry = space.entries.get(`e${String(at)}`)
      if (entry) space.put(entry, { local_path: `Moved ${String(at)}.md` })
      expect(space.knownAt(`Note ${String(at)}.md`)).toBeNull()
      expect(space.knownAt(`moved ${String(at)}.md`)).toBe(entry)
    }
    expect(walks).not.toHaveBeenCalled()
  })
})
describe('a tree of many folders gone from the account', () => {
  test('leaves the disk without a walk of every entry for each folder', async () => {
    const rows = [row('top', 'folder', null, 'Top', 'Top'), row('keep', 'note', null, 'Keep.md', 'Keep.md')]
    for (let f = 0; f < 300; f++) {
      rows.push(row(`f${String(f)}`, 'folder', 'top', `F${String(f)}`, `Top/F${String(f)}`))
      for (let n = 0; n < 5; n++) {
        rows.push(
          row(
            `n${String(f)}-${String(n)}`,
            'note',
            `f${String(f)}`,
            `N${String(n)}.md`,
            `Top/F${String(f)}/N${String(n)}.md`,
          ),
        )
      }
    }
    const disk = new MemoryDisk()
    const space = new SpaceState(spaceRow('s', '/r', 9), rows.reverse(), [], 'd', {
      platform: 'linux',
      foldsCase: true,
      disk,
      join: (a: string, b: string) => `${a}/${b}`,
    } as never)
    for (const one of rows) if (one.id !== 'keep') space.put(one, { deleted: true })
    for (const one of rows) {
      if (one.kind === 'folder') await disk.mkdir(`/r/${one.local_path}`)
      else disk.files.set(`/r/${one.local_path}`, 'x')
    }
    const walks = vi.spyOn(space.entries, 'values')
    const forgotten: string[] = []
    await settle(space, {
      keeps: () => false,
      judged: looks(disk),
      forget: (id) => forgotten.push(id),
    })
    expect(walks.mock.calls.length).toBeLessThan(10)
    expect(forgotten).toHaveLength(1500)
    expect([...space.entries.values()].filter((one) => one.local_path).map((one) => one.id)).toEqual(['keep'])
  })
})
describe('a folder deleted on another device while it waits aside', () => {
  test.each(['the folder first', 'the note first'])('goes with all sync knows of it, listed %s', async (order) => {
    const disk = new MemoryDisk()
    for (const one of ['/r', '/r/.orden-moving-a', '/r/.orden-moving-a/Sub']) disk.folders.add(one)
    disk.files.set('/r/.orden-moving-a/Sub/in.md', 'x')
    disk.files.set('/r/.orden-moving-a/.git', 'g')
    const rows = [
      row('X', 'folder', null, 'A', '.orden-moving-a'),
      row('S', 'folder', 'X', 'Sub', '.orden-moving-a/Sub'),
      row('I', 'note', 'S', 'in.md', '.orden-moving-a/Sub/in.md'),
    ].map((one) => ({ ...one, deleted: true }))
    const entries = order === 'the note first' ? [...rows].reverse() : rows
    const space = new SpaceState(spaceRow('s', '/r', 9), entries, [], 'd', {
      platform: 'linux',
      foldsCase: true,
      disk,
      join: (a: string, b: string) => `${a}/${b}`,
    } as never)
    const how = { keeps: () => false, judged: looks(disk), forget: () => undefined }
    await settle(space, how)
    expect([...disk.files.keys()]).toEqual(['/r/.orden-moving-a/.git'])
    disk.files.clear()
    await settle(space, how)
    expect(rows.map((one) => one.local_path)).toEqual(['', '', ''])
  })
})
test.each([
  ['the same name', ['A', 'A/c', 'A/c/d']],
  ['a name that differs in case', ['a', 'a/c', 'a/c/d']],
])(
  'a folder thought to stand where one is wanted, and long gone with all in it, is made anew: %s',
  async (_, thought) => {
    const disk = new MemoryDisk()
    disk.folders.add('/r')
    const folder = row('X', 'folder', null, 'A', '')
    const space = new SpaceState(spaceRow('s', '/r', 9), [folder], [], 'd', {
      platform: 'linux',
      foldsCase: true,
      disk,
      join: (a: string, b: string) => `${a}/${b}`,
    } as never)
    for (const one of thought) space.emptied.set(one, true)
    space.keeping.going.set(`${thought.at(-1)}/n.md`, 'hash')
    await settle(space, { keeps: () => false, judged: looks(disk), forget: () => undefined })
    expect([folder.local_path, [...disk.folders], [...space.emptied.keys()]]).toEqual(['A', ['/r', '/r/A'], []])
    expect(space.keeping.going.size).toBe(0)
  },
)
test.each([true, false])(
  'the notes of a folder that went are let go only when no other window is still to tell of it: %s',
  async (untold) => {
    const disk = new MemoryDisk()
    disk.folders.add('/r')
    const note = row('N', 'note', 'X', 'in.md', 'A/in.md')
    const space = new SpaceState(spaceRow('s', '/r', 9), [row('X', 'folder', null, 'A', ''), note], [], 'd', {
      platform: 'linux',
      foldsCase: true,
      disk,
      left: (path: string) => Promise.resolve(untold && path === '/r/A'),
      join: (a: string, b: string) => `${a}/${b}`,
    } as never)
    await settle(space, { keeps: () => false, judged: looks(disk), forget: () => undefined })
    expect(note.local_path).toBe(untold ? 'A/in.md' : '')
  },
)
test('a folder that cannot be read now is not taken for gone, nor are the notes in it', async () => {
  const disk = new MemoryDisk()
  for (const one of ['/r', '/r/Old']) disk.folders.add(one)
  for (const one of ['n.md', 'k.md']) disk.files.set(`/r/Old/${one}`, one)
  const reads = disk.folder.bind(disk)
  disk.folder = async (path) => path !== '/r/Old' && (await reads(path))
  const notes = [row('N', 'note', 'Y', 'n.md', 'Old/n.md'), row('K', 'note', 'X', 'k.md', 'Old/k.md')]
  const folders = [row('X', 'folder', null, 'Old', ''), row('Y', 'folder', null, 'New', '')]
  const space = new SpaceState(spaceRow('s', '/r', 9), [...folders, ...notes], [], 'd', {
    platform: 'linux',
    foldsCase: true,
    disk,
    join: (a: string, b: string) => `${a}/${b}`,
  } as never)
  await settle(space, { keeps: () => false, judged: looks(disk), forget: () => undefined })
  expect(notes.map((one) => disk.files.get(`/r/${one.local_path}`))).toEqual(['n.md', 'k.md'])
})
describe('a folder the tree shows with nothing of it on this disk', () => {
  test('is the folder a note made or moved there goes into, not a new one of the same name', () => {
    const space = new SpaceState(
      spaceRow('s', '/r', 9),
      [row('W', 'folder', null, 'Work', ''), row('N', 'note', 'W', 'away.md', '')],
      [],
      'd',
      { platform: 'linux', foldsCase: true } as never,
    )
    expect(space.folderAt('Work')).toBe('W')
    expect(space.folderAt('work')).toBe('W')
    expect(space.folderAt('Other')).toBeUndefined()
  })
  test('is not one that is gone', () => {
    const gone = { ...row('W', 'folder', null, 'Work', ''), deleted: true }
    const space = new SpaceState(spaceRow('s', '/r', 9), [gone], [], 'd', {
      platform: 'linux',
      foldsCase: true,
    } as never)
    expect(space.folderAt('Work')).toBeUndefined()
  })
})
describe('two entries of one name beside one that holds its number', () => {
  test('numbers the second past the number the other holds, never onto it (#1630)', () => {
    const space = new SpaceState(
      spaceRow('s', '/r', 9),
      [
        row('a', 'file', null, 'App.application', 'App.application'),
        row('b', 'file', null, 'App.application', ''),
        row('c', 'file', null, 'App 2.application', 'App 2.application'),
      ],
      [],
      'd',
      { platform: 'linux', foldsCase: false } as never,
    )
    expect(Object.fromEntries(space.paths())).toEqual({
      a: 'App.application',
      b: 'App 3.application',
      c: 'App 2.application',
    })
  })
})
describe('the names a space shows for what the account holds', () => {
  const named = (root: string, platform: string) => {
    const entries = [row('Q', 'note', null, 'What? Now.md', ''), row('C', 'note', null, 'Q1: costs.md', '')]
    const space = new SpaceState(spaceRow('s', root, 9), entries, [], 'd', {
      platform,
      foldsCase: true,
    } as never)
    return [...space.paths().values()].sort()
  }
  test('are the names themselves in a space Orden keeps, on every platform', () => {
    for (const platform of ['windows', 'mac', 'other']) {
      expect(named('/home/me/Orden/.orden/Notes/Notes', platform)).toEqual(['Q1: costs.md', 'What? Now.md'])
    }
  })
  test('are still made fit for the disk in a space that is a folder there', () => {
    expect(named('C:\\Users\\me\\Notes', 'windows')).toEqual(['Q1_ costs.md', 'What_ Now.md'])
    expect(named('/Users/me/Notes', 'mac')).toEqual(['Q1_ costs.md', 'What? Now.md'])
  })
})
test.each([
  ['A', 'What_.md', 'F/What_.md'],
  ['Z', 'What_.md', 'F/What_.md'],
  ['A', 'what?.md', 'F/what_.md'],
])(
  'a note keeps its name on a disk that cannot tell another one from it, whichever came first: %s, %s',
  async (id, name, kept) => {
    const disk = new MemoryDisk('windows')
    for (const path of ['/r', '/r/F']) disk.folders.add(path)
    disk.files.set('/r/F/What_.md', 'mine')
    const rows = [row('F', 'folder', null, 'F', 'F'), row('M', 'note', 'F', name, 'F/What_.md')]
    const space = new SpaceState(spaceRow('s', '/r', 9), rows, [], 'd', {
      platform: 'windows',
      foldsCase: true,
      disk,
      join: (a: string, b: string) => `${a}/${b}`,
    } as never)
    space.add(row(id, 'note', 'F', 'What?.md', ''))
    await settle(space, { keeps: () => false, judged: looks(disk, '/r'), forget: () => undefined })
    expect([space.entries.get('M')?.local_path, space.placeOf(id)]).toEqual([kept, 'F/What_ 2.md'])
  },
)
describe('an answer to a folder op', () => {
  const space = (rows: EntryRow[], outbox: Op[] = []) =>
    new SpaceState(
      spaceRow('s', '/r', 9),
      rows,
      outbox.map((op) => ({ row: {} as never, record: { t: 'op', op } })),
      'd',
      { platform: 'linux', foldsCase: true } as never,
    )
  const tree = () => [
    row('O', 'folder', null, 'Outer', ''),
    row('I', 'folder', 'O', 'Inner', ''),
    row('N', 'note', 'I', 'Note.md', ''),
  ]
  const liveInDeleted = (state: SpaceState) => {
    const entries = state.confirmed().entries
    return [...entries.values()]
      .filter((one) => !one.deleted && one.parent !== null && entries.get(one.parent)?.deleted)
      .map((one) => one.id)
  }
  test('a delete takes what the folder held, so putting back the folder around it shows nothing of it', () => {
    const rows = tree()
    const held = space(rows)
    held.answered({ op: 'a', t: 'delete', id: 'I', seen: 9 }, { op: 'a', ok: true })
    expect(liveInDeleted(held)).toEqual([])
    const later = space(rows, [
      { op: 'b', t: 'delete', id: 'O', seen: 9 },
      { op: 'c', t: 'restore', id: 'O', seen: 9 },
    ])
    const shown = later.shown().entries
    expect(['O', 'I', 'N'].map((id) => shown.get(id)?.deleted)).toEqual([false, true, true])
  })
  test.each([
    { op: 'a', t: 'restore', id: 'N', seen: 9 } as const,
    { op: 'a', t: 'rename', id: 'N', name: 'New.md', seen: 9 } as const,
    { op: 'a', t: 'move', id: 'N', parent: 'I', seen: 9 } as const,
  ])('a $t of what lies in a deleted folder brings back the folders above it', (op) => {
    const rows = tree().map((one) => ({ ...one, deleted: true }))
    const held = space(rows)
    held.answered(op, { op: 'a', ok: true, id: 'N', parent: 'I', name: 'Note.md' })
    expect(liveInDeleted(held)).toEqual([])
    expect(['O', 'I', 'N'].map((id) => held.confirmed().entries.get(id)?.deleted)).toEqual([false, false, false])
  })
})
test('a new file moved into a new folder stays where it is while the answer for the folder is awaited (lxorb/orden-issues#2829)', async () => {
  const disk = new MemoryDisk()
  for (const one of ['/r', '/r/Trip']) disk.folders.add(one)
  disk.bytes.set('/r/Trip/photo.png', new Uint8Array([1]))
  const folder = { ...row('F', 'folder', null, 'Trip', 'Trip'), seq: null }
  const photo = { ...row('P', 'file', 'F', 'photo.png', 'Trip/photo.png'), seq: null }
  const create: Op = { op: 'a', t: 'create', id: 'P', kind: 'file', parent: 'F', name: 'photo.png', seen: 0 }
  const mkdir: Op = { op: 'b', t: 'mkdir', id: 'F', parent: null, name: 'Trip', seen: 0 }
  const outbox = [
    { row: {} as never, record: { t: 'op', op: create } as const },
    { row: {} as never, record: { t: 'op', op: mkdir, sent: true } as const },
  ]
  const space = new SpaceState(spaceRow('s', '/r', 0), [folder, photo], outbox, 'd', {
    platform: 'linux',
    foldsCase: true,
    disk,
    join: (a: string, b: string) => `${a}/${b}`,
  } as never)
  await settle(space, { keeps: () => false, judged: looks(disk), forget: () => undefined })
  expect(photo.local_path).toBe('Trip/photo.png')
  expect([...disk.bytes.keys()]).toEqual(['/r/Trip/photo.png'])
})
describe('a folder that stands where another folder is wanted', () => {
  async function settledIn(note: EntryRow) {
    const disk = new MemoryDisk()
    for (const one of ['/r', '/r/Old', '/r/work']) disk.folders.add(one)
    disk.files.set('/r/Old/Ideas.md', 'i')
    const folder = row('F', 'folder', null, 'work', 'Old')
    const space = new SpaceState(spaceRow('s', '/r', 9), [folder, note], [], 'd', {
      platform: 'linux',
      foldsCase: true,
      disk,
      join: (a: string, b: string) => `${a}/${b}`,
    } as never)
    const how = {
      keeps: () => false,
      judged: looks(disk),
      forget: () => undefined,
    }
    await settle(space, how)
    return { disk, folder }
  }
  test('is that folder, and takes the notes of its old place (lxorb/orden-issues#2764)', async () => {
    const note = row('N', 'note', 'F', 'Ideas.md', 'Old/Ideas.md')
    const { disk, folder } = await settledIn(note)
    expect([folder.local_path, note.local_path]).toEqual(['work', 'work/Ideas.md'])
    expect([...disk.files.keys()]).toEqual(['/r/work/Ideas.md'])
    expect([...disk.folders].sort()).toEqual(['/r', '/r/work'])
  })
  test('lets a note wanted at the name of its old place step out of it', async () => {
    const note = row('N', 'note', null, 'Old', 'Old/Ideas.md')
    const { disk, folder } = await settledIn(note)
    expect([folder.local_path, note.local_path]).toEqual(['work', 'Old'])
    expect([...disk.files.keys()]).toEqual(['/r/Old'])
    expect([...disk.folders].sort()).toEqual(['/r', '/r/work'])
  })
})
test('the notes of a folder are those that lie in it or belong in it, also one that is not on this device', () => {
  const entries = [
    row('f', 'folder', null, 'New', 'Old'),
    row('here', 'note', 'f', 'here.md', 'Old/here.md'),
    row('away', 'note', 'f', 'away.md', ''),
    row('beside', 'note', null, 'New.md', 'New.md'),
  ]
  const space = new SpaceState(spaceRow('s', '/r', 9), entries, [], 'd', {
    platform: 'linux',
    foldsCase: true,
    disk: new MemoryDisk(),
    join: (a: string, b: string) => `${a}/${b}`,
  } as never)
  expect([space.idsIn('Old'), space.idsIn('new'), space.idsIn('New/away.md')]).toEqual([
    ['here'],
    ['here', 'away'],
    ['away'],
  ])
})
test('a folder that moves takes along what is in it, however its accents are written (lxorb/orden-issues#3329)', () => {
  const [one, two] = ['Cafe\u0301', 'Caf\u00e9']
  const note = row('n', 'note', 'f', 'n.md', `${one}/n.md`)
  const space = new SpaceState(spaceRow('s', '/r', 9), [row('f', 'folder', null, two, two), note], [], 'd', {
    platform: 'mac',
    foldsCase: true,
    disk: new MemoryDisk(),
    join: (a: string, b: string) => `${a}/${b}`,
  } as never)
  space.emptied.set(`${one}/Old`, true)
  space.keeping.going.set(`${one}/Old/x.md`, 'hash')
  space.carries([...space.entries.values()], two, 'Bar')
  expect([...space.entries.values()].map((entry) => entry.local_path)).toEqual(['Bar', 'Bar/n.md'])
  expect([...space.emptied.keys(), ...space.keeping.going.keys()]).toEqual(['Bar/Old', 'Bar/Old/x.md'])
})
