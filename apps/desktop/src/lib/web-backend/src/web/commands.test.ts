import '../../../sync-ports'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { AssetRow, FileRow, Held, SnapshotRow } from './store'
import type { Opener } from '../../../workspace/src/openers'
import type { SpaceLinks } from '@orden/scan/note'

const disk = vi.hoisted(() => {
  const files = new Map<string, FileRow>()
  const assets = new Map<string, AssetRow>()
  const meta = new Map<string, string>()
  const snapshots: SnapshotRow[] = []
  const reads: FileRow[][] = []
  const sized = { yes: true }
  const learnt = new Map<string, number>()
  const planes = new Map<string, unknown>()
  const lands = null as null | ((path: string) => void)
  return { files, assets, meta, snapshots, reads, sized, learnt, planes, lands }
})
const desk = vi.hoisted(() => ({ yes: false }))
vi.mock('../../../platform/src/api', async (load) => ({
  ...(await load<object>()),
  get isDesktop() {
    return desk.yes
  },
}))
vi.mock('./store', () => ({
  KEEP: '.keep',
  swap: (path: string, seen: Held | null, next: Held | null) => {
    disk.lands?.(path)
    disk.lands = null
    const row = disk.files.get(path)
    if ((row?.content ?? null) !== (seen && 'content' in seen ? seen.content : null)) return Promise.resolve(false)
    if (!seen && disk.assets.has(path)) return Promise.resolve(false)
    disk.files.delete(path)
    if (next && 'content' in next) {
      disk.files.set(path, { path, content: next.content, created: row?.created ?? 0, modified: 0 })
      if (next.plane) disk.planes.set(path, next.plane)
      else disk.planes.delete(path)
    } else if (next) disk.assets.set(path, { path, ...next, modified: 0 })
    return Promise.resolve(true)
  },
  treeAt: () => null,
  trees: () => [],
  keepsOwnRows: () => true,
  files: {
    get: (path: string) => Promise.resolve(disk.files.get(path)),
    paths: () => Promise.resolve([...disk.files.keys()].sort()),
    each: (visit: (row: FileRow) => void) => {
      for (const path of [...disk.files.keys()].sort()) visit(disk.files.get(path)!)
      return Promise.resolve()
    },
    between: (from: string, to: string) => {
      const rows = [...disk.files.keys()]
        .sort()
        .filter((path) => path >= from && path <= to)
        .map((path) => disk.files.get(path)!)
      disk.reads.push(rows)
      return Promise.resolve(rows)
    },
    put: (row: FileRow) => Promise.resolve(void disk.files.set(row.path, row)),
    write: (path: string, content: string, at: number, plane?: unknown) => {
      const created = disk.files.get(path)?.created ?? at
      if (plane) disk.planes.set(path, plane)
      else disk.planes.delete(path)
      return Promise.resolve(void disk.files.set(path, { path, content, created, modified: at }))
    },
    remove: (path: string) => Promise.resolve(void disk.files.delete(path)),
    move: (rows: FileRow[], gone: string[]) => {
      for (const row of rows) disk.files.set(row.path, row)
      for (const path of gone) {
        if (!rows.some((row) => row.path === path)) disk.files.delete(path)
      }
      return Promise.resolve()
    },
  },
  assets: {
    get: (path: string) => Promise.resolve(disk.assets.get(path)),
    paths: () => Promise.resolve([...disk.assets.keys()].sort()),
    put: (row: AssetRow) => Promise.resolve(void disk.assets.set(row.path, row)),
    remove: (path: string) => Promise.resolve(void disk.assets.delete(path)),
  },
  stats: {
    holds: (path: string) =>
      Promise.resolve(
        [...disk.files.keys(), ...disk.assets.keys()].some((one) => one === path || one.startsWith(`${path}/`)),
      ),
    all: () =>
      Promise.resolve([
        ...[...disk.files.values()].map((row) => {
          const size = disk.sized.yes ? row.content.length : disk.learnt.get(row.path)
          const plane = disk.planes.get(row.path)
          return {
            path: row.path,
            modified: row.modified,
            created: row.created,
            ...(size === undefined ? {} : { size }),
            ...(plane ? { plane } : {}),
          }
        }),
        ...[...disk.assets.values()].map((row) => ({
          path: row.path,
          modified: row.modified,
          created: row.modified,
          ...(disk.sized.yes ? { size: row.data.length } : {}),
        })),
      ]),
    learn: (found: { path: string; size: number; plane?: unknown }[]) => {
      for (const one of found) {
        disk.learnt.set(one.path, one.size)
        if (one.plane) disk.planes.set(one.path, one.plane)
      }
      return Promise.resolve()
    },
  },
  meta: {
    get: (key: string) => Promise.resolve(disk.meta.get(key)),
    put: (key: string, value: string) => Promise.resolve(void disk.meta.set(key, value)),
    remove: (key: string) => Promise.resolve(void disk.meta.delete(key)),
    keys: () => Promise.resolve([...disk.meta.keys()].sort()),
  },
  snapshots: {
    put: (row: SnapshotRow) => {
      const at = disk.snapshots.findIndex((one) => row.id !== undefined && one.id === row.id)
      if (at >= 0) disk.snapshots[at] = row
      else disk.snapshots.push({ ...row, id: (disk.snapshots.at(-1)?.id ?? 0) + 1 })
      return Promise.resolve()
    },
    get: (id: number) => Promise.resolve(disk.snapshots.find((one) => one.id === id)),
    newest: (notePath: string) => Promise.resolve(disk.snapshots.filter((one) => one.notePath === notePath).at(-1)),
    idsOf: (notePath: string) =>
      Promise.resolve(disk.snapshots.filter((one) => one.notePath === notePath).map((one) => one.id ?? 0)),
    remove: (id: number) => {
      const at = disk.snapshots.findIndex((one) => one.id === id)
      if (at >= 0) disk.snapshots.splice(at, 1)
      return Promise.resolve()
    },
    forNote: (notePath: string) => Promise.resolve(disk.snapshots.filter((one) => one.notePath === notePath)),
  },
}))
function memoryStorage(): Storage {
  const held = new Map<string, string>()
  return {
    get length() {
      return held.size
    },
    key: (at) => [...held.keys()][at] ?? null,
    getItem: (key) => held.get(key) ?? null,
    setItem: (key, value) => void held.set(key, value),
    removeItem: (key) => void held.delete(key),
    clear: () => held.clear(),
  }
}
vi.stubGlobal('localStorage', memoryStorage())
const { MOST_NOTE_BYTES, SCANNED_AT_ONCE, TOO_LARGE, seed, webInvoke } = await import('./commands')
const { stamped, stampOf } = await import('../../../theme/src/stamp')
const { forgetSeedStore, rememberSeedIn, seedSpaceRoot } = await import('../../../seeded/src/api')
const { WELCOME, WELCOME_PATH } = await import('@orden/contracts')
const { openerFor } = await import('../../../workspace/src/openers')
const { keptAway, NOT_HERE } = await import('../../../away/src/api')
const { indexed } = await import('@orden/scan/indexed')
const write = (path: string, content = '') => webInvoke('write_note', { path, content })
const read = (path: string) => webInvoke<string>('read_note', { path })
const paths = () => [...disk.files.keys()].sort()
const rename = (from: string, to: string, more = {}) => webInvoke('rename_note', { from, to, ...more })
const copy = (from: string, to: string) => webInvoke('copy_path', { from, to })
const trash = (path: string, kind = 'note', more = {}) =>
  webInvoke<{ id: string }>('trash_item', { path, kind, ...more })
const restore = (id: string) => webInvoke<string>('restore_trash', { id })
const highlight = (path: string, content: string) => webInvoke('write_highlights', { path, content })
interface Listed {
  name: string
  path: string
  evicted?: boolean
  children: Listed[]
}
const treeOf = (more = {}) => webInvoke<Listed>('read_tree', { root: '/Notes', ...more })
const scan = () => webInvoke<SpaceLinks>('scan_links', { root: '/Notes' })
const picture = (path: string, data = 'AAAA', type = 'image/png') =>
  void disk.assets.set(path, { path, type, data, modified: 1 })
beforeEach(() => {
  disk.files.clear()
  disk.assets.clear()
  disk.meta.clear()
  disk.snapshots.length = 0
  disk.reads.length = 0
  disk.sized.yes = true
  disk.learnt.clear()
  disk.planes.clear()
  localStorage.clear()
  forgetSeedStore()
  keptAway.clear()
})
describe('a note too large to be one', () => {
  const crate = readFileSync(
    fileURLToPath(new URL('../../../../../src-tauri/crates/notes/src/notes.rs', import.meta.url)),
    'utf8',
  )
  test('is refused past the ceiling the desktop refuses at, in the same words', () => {
    expect(MOST_NOTE_BYTES).toBe(64 * 1024 * 1024)
    expect(crate).toContain('pub const MOST_NOTE_BYTES: u64 = 64 * 1024 * 1024;')
    expect(crate).toContain(`pub const TOO_LARGE: &str = "${TOO_LARGE}";`)
  })
  test('is counted in bytes, so a note of wide letters is refused before its length is', async () => {
    const at = (content: string) => {
      disk.files.set('/Notes/Dump.md', { path: '/Notes/Dump.md', content, created: 1, modified: 1 })
      return read('/Notes/Dump.md')
    }
    const wide = '€'.repeat(Math.floor(MOST_NOTE_BYTES / 3) + 1)
    await expect(at('x'.repeat(MOST_NOTE_BYTES + 1))).rejects.toThrow(TOO_LARGE)
    await expect(at(wide)).rejects.toThrow(TOO_LARGE)
    expect(await at('x'.repeat(MOST_NOTE_BYTES))).toHaveLength(MOST_NOTE_BYTES)
    expect(await at('€ and more')).toBe('€ and more')
  })
})
describe('a write over a file that will not read as words (lxorb/orden-issues#2240)', () => {
  const trashed = async () => (await webInvoke<{ from: string }[]>('list_trash')).map((one) => one.from)
  test('sets bytes at that place aside in Recently deleted, then writes', async () => {
    await webInvoke('write_bytes', { path: '/Notes/photo.png', base64: 'AQI=' })
    await write('/Notes/photo.png', 'words now')
    expect(await read('/Notes/photo.png')).toBe('words now')
    expect(await trashed()).toEqual(['/Notes/photo.png'])
    expect([...disk.assets.values()].map((one) => one.data)).toEqual(['AQI='])
  })
  test('of a note keeps bytes that are not words as they are, and reads as there but unread (#2263)', async () => {
    await webInvoke('write_bytes', { path: '/Notes/odd.md', base64: '//4=' })
    await expect(read('/Notes/odd.md')).rejects.toThrow()
    expect(disk.assets.get('/Notes/odd.md')?.data).toBe('//4=')
    expect([...new Uint8Array(await webInvoke<ArrayBuffer>('read_file', { path: '/Notes/odd.md' }))]).toEqual([
      255, 254,
    ])
    const { lookThrough } = await import('../../../platform/src/api')
    expect(await lookThrough(webInvoke, '/Notes/odd.md', true)).toEqual({ kind: 'unread', token: expect.any(String) })
    await write('/Notes/odd.md', 'words now')
    expect(await read('/Notes/odd.md')).toBe('words now')
    expect(await trashed()).toEqual(['/Notes/odd.md'])
    expect([...disk.assets.values()].map((one) => one.data)).toEqual(['//4='])
  })
  test('written over a note, keeps its bytes the one holder of the place through a rename and the trash (#2263)', async () => {
    await write('/Notes/N.md', 'old words')
    await webInvoke('write_bytes', { path: '/Notes/N.md', base64: '//4=' })
    await webInvoke('rename_note', { from: '/Notes/N.md', to: '/Notes/M.md' })
    await expect(read('/Notes/M.md')).rejects.toThrow()
    expect(disk.assets.get('/Notes/M.md')?.data).toBe('//4=')
    const { id } = await webInvoke<{ id: string }>('trash_item', { path: '/Notes/M.md', kind: 'note' })
    await webInvoke('restore_trash', { id })
    await expect(read('/Notes/M.md')).rejects.toThrow()
    expect(disk.assets.get('/Notes/M.md')?.data).toBe('//4=')
  })
  test('left beside an older note by an earlier build, is not dropped for it (#2263)', async () => {
    disk.files.set('/Notes/L.md', { path: '/Notes/L.md', content: 'older words', created: 1, modified: 5 })
    disk.assets.set('/Notes/L.md', { path: '/Notes/L.md', type: 'text/markdown', data: '//4=', modified: 1 })
    await expect(read('/Notes/L.md')).rejects.toThrow()
    expect(disk.assets.get('/Notes/L.md')?.data).toBe('//4=')
  })
  test('sets a note too large to read aside, then writes', async () => {
    disk.files.set('/Notes/Dump.md', {
      path: '/Notes/Dump.md',
      content: 'x'.repeat(MOST_NOTE_BYTES + 1),
      created: 1,
      modified: 1,
    })
    await write('/Notes/Dump.md', 'short')
    expect(await read('/Notes/Dump.md')).toBe('short')
    expect(await trashed()).toEqual(['/Notes/Dump.md'])
  })
  test('sets nothing aside where a note reads, is empty or is not there', async () => {
    await write('/Notes/Idea.md', 'one')
    await write('/Notes/Blank.md', '')
    for (const path of ['/Notes/Idea.md', '/Notes/Blank.md', '/Notes/New.md']) await write(path, 'two')
    expect(await trashed()).toEqual([])
  })
  test('writes nothing where the bytes cannot be set aside', async () => {
    disk.assets.set('/.trash/odd.png', { path: '/.trash/odd.png', type: 'image/png', data: 'AQI=', modified: 1 })
    await expect(write('/.trash/odd.png', 'words')).rejects.toThrow()
    expect(disk.files.has('/.trash/odd.png')).toBe(false)
  })
})
describe('a name a disk could not hold', () => {
  test('is a note or folder name like any other, since a space keeps notes by their names, not as files', async () => {
    await write('/Notes/Plan.md', '# Plan')
    await rename('/Notes/Plan.md', '/Notes/nul.md')
    await rename('/Notes/nul.md', '/Notes/What? Now.md')
    await webInvoke('create_folder', { path: '/Notes/COM¹' })
    await write('/Notes/lpt1.md', 'x')
    await copy('/Notes/What? Now.md', '/Notes/a<b>c.md')
    expect(paths()).toEqual(expect.arrayContaining(['/Notes/What? Now.md', '/Notes/a<b>c.md', '/Notes/lpt1.md']))
    expect(paths()).not.toContain('/Notes/Plan.md')
    expect(await read('/Notes/What? Now.md')).toBe('# Plan')
    expect(await read('/Notes/lpt1.md')).toBe('x')
  })
})
describe('versions of a note', () => {
  const keep = (content: string, source?: string) =>
    webInvoke('snapshot_note', { path: '/Notes/Plane.canvas', content, source })
  test('name no agent, even when an older app asks one be named or one was', async () => {
    const { snapshots } = await import('./store')
    await snapshots.put({
      notePath: '/Notes/Plane.canvas',
      content: 'old',
      taken_at: 1,
      size: 3,
      source: 'Codex',
    } as never)
    await keep('plane', 'Claude Code')
    const listed = await webInvoke<{ source?: string }[]>('list_snapshots', { path: '/Notes/Plane.canvas' })
    expect(listed).toHaveLength(2)
    expect(JSON.stringify(listed)).not.toMatch(/Claude Code|Codex|source/)
  })
  test('are compared with the newest alone, and forty are kept', async () => {
    const { snapshots } = await import('./store')
    const every = vi.spyOn(snapshots, 'forNote')
    for (let one = 0; one < 45; one++) await keep(`plane ${String(one)}`)
    await keep('plane 44')
    expect(every).not.toHaveBeenCalled()
    expect(disk.snapshots).toHaveLength(40)
    expect(disk.snapshots.at(0)?.content).toBe('plane 5')
    expect(disk.snapshots.at(-1)).toMatchObject({ content: 'plane 44' })
  })
  test('are read back one at a time by the id the listing gave out', async () => {
    await keep('first')
    await keep('second')
    const id = disk.snapshots.find((one) => one.content === 'first')?.id
    expect(await webInvoke('read_snapshot', { path: String(id) })).toBe('first')
  })
})
describe('notes', () => {
  test('are written, read back and deleted', async () => {
    await write('/Notes/Idea.md', '# Idea')
    expect(await read('/Notes/Idea.md')).toBe('# Idea')
    await webInvoke('delete_note', { path: '/Notes/Idea.md' })
    await expect(read('/Notes/Idea.md')).rejects.toThrow()
  })
  test('keep the moment they were made across a rewrite', async () => {
    await write('/Notes/Idea.md', 'one')
    const made = disk.files.get('/Notes/Idea.md')?.created
    await write('/Notes/Idea.md', 'two')
    expect(disk.files.get('/Notes/Idea.md')?.created).toBe(made)
  })
  test('take the times they are handed, words and pictures alike', async () => {
    await write('/Notes/Old.md', 'one')
    await webInvoke('write_bytes', { path: '/Notes/old.png', base64: 'AQI=' })
    await webInvoke('set_file_times', {
      path: '/Notes/Old.md',
      modified: 1_600_000_000_000,
      created: 1_500_000_000_000,
    })
    await webInvoke('set_file_times', { path: '/Notes/old.png', modified: 1_600_000_000_000 })
    expect(disk.files.get('/Notes/Old.md')).toMatchObject({ modified: 1_600_000_000_000, created: 1_500_000_000_000 })
    expect(disk.assets.get('/Notes/old.png')?.modified).toBe(1_600_000_000_000)
    await expect(webInvoke('set_file_times', { path: '/Notes/Gone.md', modified: 1 })).rejects.toThrow()
  })
  test('are looked at with a token that follows their words, and a gone one has none', async () => {
    const look = (path: string) => webInvoke<{ kind: string; text?: string; token?: string }>('look_note', { path })
    await write('/Notes/Idea.md', 'words')
    const first = await look('/Notes/Idea.md')
    expect(first).toEqual({ kind: 'text', text: 'words', token: expect.stringMatching(/\.dba36bffa5cab0f9/) })
    await write('/Notes/Idea.md', 'wordz')
    expect((await look('/Notes/Idea.md')).token).not.toBe(first.token)
    await write('/Notes/Idea.md', 'words')
    expect(await look('/Notes/Idea.md')).toEqual(first)
    expect(await look('/Notes/Gone.md')).toEqual({ kind: 'gone' })
  })
})
describe('a file made new', () => {
  test('never takes the place of one there: it steps to the next name, or is refused when it must have its own', async () => {
    await write('/Notes/Idea.md', 'there')
    await write('/Notes/Trip/a.md', 'theirs')
    expect(await webInvoke('write_note', { path: '/Notes/Idea.md', content: 'new', fresh: '/Notes/Idea.md' })).toBe(
      'Idea 2.md',
    )
    expect(
      await webInvoke('write_note', {
        path: '/Notes/Idea.md',
        content: 'new',
        fresh: '/Notes/Idea.md',
        taken: 'refuse',
      }),
    ).toBeNull()
    const bytes = new Uint8Array([1, 2])
    expect(await webInvoke('write_bytes', { path: '/Notes/Trip/a.png', bytes, fresh: '/Notes/Trip' })).toBe(
      'Trip 2/a.png',
    )
    expect(disk.files.get('/Notes/Idea.md')?.content).toBe('there')
    expect(disk.files.get('/Notes/Idea 2.md')?.content).toBe('new')
    expect(disk.files.get('/Notes/Trip/a.md')?.content).toBe('theirs')
    expect(disk.assets.has('/Notes/Trip 2/a.png')).toBe(true)
  })
  test('never takes the place of one another tab makes after the look, and steps on or is refused the same', async () => {
    await write('/Notes/Read me.md', 'x')
    const theirs = (path: string) => void disk.files.set(path, { path, content: 'theirs', created: 1, modified: 1 })
    const put = async (command: string, args: Record<string, unknown>) => {
      disk.lands = theirs
      return webInvoke(command, args)
    }
    const note = { path: '/Notes/Idea.md', content: 'mine', fresh: '/Notes/Idea.md' }
    expect(await put('write_note', note)).toBe('Idea 2.md')
    const own = { path: '/Notes/Own.md', content: 'mine', fresh: '/Notes/Own.md', taken: 'refuse' }
    expect(await put('write_note', own)).toBeNull()
    const bytes = new Uint8Array([1, 2])
    expect(await put('write_bytes', { path: '/Notes/a.png', bytes, fresh: '/Notes/a.png' })).toBe('a 2.png')
    const asset = { notePath: '/Notes/Read me.md', folder: '', name: 'b.png', bytes: [1] }
    expect(await put('save_asset', asset)).toBe('b 2.png')
    for (const path of ['/Notes/Idea.md', '/Notes/Own.md', '/Notes/a.png', '/Notes/b.png']) {
      expect(disk.files.get(path)?.content).toBe('theirs')
    }
    expect(disk.files.get('/Notes/Idea 2.md')?.content).toBe('mine')
    expect([...disk.assets.keys()].sort()).toEqual(['/Notes/a 2.png', '/Notes/b 2.png'])
  })
})
describe('a folder made new', () => {
  test('steps past a folder of its name and answers where it was made', async () => {
    await write('/Notes/Trip/a.md', 'theirs')
    expect(await webInvoke('fresh_folder', { path: '/Notes/Trip' })).toBe('/Notes/Trip 2')
    expect(disk.files.get('/Notes/Trip/a.md')?.content).toBe('theirs')
  })
})
describe('renaming', () => {
  test('takes everything under a folder along', async () => {
    await write('/Notes/Work/a.md', 'a')
    await write('/Notes/Work/deep/b.md', 'b')
    await rename('/Notes/Work', '/Notes/Done')
    expect(paths()).toEqual(['/Notes/Done/a.md', '/Notes/Done/deep/b.md'])
    expect(await read('/Notes/Done/deep/b.md')).toBe('b')
  })
  test('refuses a name a note already has', async () => {
    await write('/Notes/a.md', 'a')
    await write('/Notes/b.md', 'b')
    await expect(rename('/Notes/a.md', '/Notes/b.md')).rejects.toThrow()
    expect(await read('/Notes/b.md')).toBe('b')
  })
  test('refuses a name a folder already has', async () => {
    await write('/Notes/a.md', 'a')
    await write('/Notes/Work/b.md', 'b')
    await expect(rename('/Notes/a.md', '/Notes/Work')).rejects.toThrow()
    expect(paths()).toEqual(['/Notes/Work/b.md', '/Notes/a.md'])
  })
  test('refused, moves none of the pictures along', async () => {
    await write('/Notes/Trip/a.md', 'a')
    picture('/Notes/Trip/map.png')
    await write('/Notes/Done/b.md', 'b')
    await expect(rename('/Notes/Trip', '/Notes/Done')).rejects.toThrow()
    expect([...disk.assets.keys()]).toContain('/Notes/Trip/map.png')
  })
  test('refuses to rename something that is not there', async () => {
    await expect(rename('/Notes/gone.md', '/Notes/here.md')).rejects.toThrow()
  })
  test('never puts a PDF over another one', async () => {
    picture('/Notes/A/slides.pdf', 'AAAA', 'application/pdf')
    picture('/Notes/B/slides.pdf', 'BBBB', 'application/pdf')
    await highlight('/Notes/B/slides.pdf', '{"b":1}')
    await highlight('/Notes/A/slides.pdf', '{"a":1}')
    await expect(rename('/Notes/A/slides.pdf', '/Notes/B/slides.pdf')).rejects.toThrow(/already lives there/)
    expect(disk.assets.get('/Notes/B/slides.pdf')?.data).toBe('BBBB')
    expect(disk.assets.get('/Notes/A/slides.pdf')?.data).toBe('AAAA')
    expect(disk.files.get('/Notes/B/slides.pdf.highlights.json')?.content).toBe('{"b":1}')
  })
  test('never puts a folder over one that holds only pictures', async () => {
    picture('/Notes/img/image.png', 'AAAA')
    picture('/Notes/assets/image.png', 'BBBB')
    await expect(rename('/Notes/img', '/Notes/assets')).rejects.toThrow(/already lives there/)
    expect(disk.assets.get('/Notes/assets/image.png')?.data).toBe('BBBB')
    expect(disk.assets.get('/Notes/img/image.png')?.data).toBe('AAAA')
  })
})
describe('copying', () => {
  test('takes everything under a folder, both stores, and leaves the original', async () => {
    await write('/Notes/Trip/Trip.md', '# Trip')
    picture('/Notes/Trip/map.png', 'AQID')
    await copy('/Notes/Trip', '/Notes/Trip copy')
    expect(await read('/Notes/Trip copy/Trip.md')).toBe('# Trip')
    expect(await read('/Notes/Trip/Trip.md')).toBe('# Trip')
    expect(disk.assets.get('/Notes/Trip copy/map.png')?.data).toBe('AQID')
  })
  test("brings a PDF's highlights along", async () => {
    picture('/Notes/paper.pdf', '', '')
    await highlight('/Notes/paper.pdf', '{"version":1}')
    await copy('/Notes/paper.pdf', '/Notes/paper copy.pdf')
    expect(disk.assets.has('/Notes/paper copy.pdf')).toBe(true)
    expect(disk.files.get('/Notes/paper copy.pdf.highlights.json')?.content).toBe('{"version":1}')
  })
  test('never writes over anything, and never into itself', async () => {
    await write('/Notes/a.md', 'a')
    await write('/Notes/b.md', 'b')
    await write('/Notes/Work/c.md', 'c')
    await expect(copy('/Notes/a.md', '/Notes/b.md')).rejects.toThrow()
    await expect(copy('/Notes/Work', '/Notes/Work/Work')).rejects.toThrow()
    expect(await read('/Notes/b.md')).toBe('b')
  })
  test('never writes into a folder that holds only pictures', async () => {
    picture('/Notes/img/image.png')
    picture('/Notes/assets/image.png', 'BBBB')
    await expect(copy('/Notes/img', '/Notes/assets')).rejects.toThrow(/already lives there/)
    expect(disk.assets.get('/Notes/assets/image.png')?.data).toBe('BBBB')
  })
})
describe('spaces', () => {
  test('are the folders under the root, in order, dot folders left out', async () => {
    await write('/Work/a.md')
    await write('/Notes/b.md')
    await write('/.trash/1/c.md')
    expect(await webInvoke('list_spaces')).toEqual([
      { name: 'Notes', path: '/Notes' },
      { name: 'Work', path: '/Work' },
    ])
  })
  test('step their name rather than joining an existing one', async () => {
    expect(await webInvoke('create_space', { name: 'Notes' })).toEqual({
      name: 'Notes',
      path: '/Notes',
    })
    expect(await webInvoke('create_space', { name: 'Notes' })).toEqual({
      name: 'Notes 2',
      path: '/Notes 2',
    })
  })
})
describe('whether anything is at a path', () => {
  test('answers for a note, a picture and a folder, and not for a name it only begins', async () => {
    await write('/Notes/Plan.md', '# Plan')
    await webInvoke('create_folder', { path: '/Notes/Empty' })
    picture('/Notes/Pics/shot.png')
    await webInvoke('save_asset', {
      notePath: '/Notes/Plan.md',
      folder: 'Pics',
      name: 'other.png',
      bytes: [1, 2, 3],
    }).catch(() => undefined)
    const at = (path: string) => webInvoke<boolean>('path_exists', { path })
    expect(await at('/Notes/Plan.md')).toBe(true)
    expect(await at('/Notes')).toBe(true)
    expect(await at('/Notes/Empty')).toBe(true)
    expect(await at('/Notes/Plan')).toBe(false)
    expect(await at('/Notes/Gone.md')).toBe(false)
  })
})
describe('a file the app reads as words, written as bytes', () => {
  const base64 = (text: string) => Buffer.from(text, 'utf8').toString('base64')
  const bytesOf = async (path: string) => {
    const uri = await webInvoke<string>('read_asset', { path })
    return Buffer.from(uri.slice(uri.indexOf(',') + 1), 'base64').toString('utf8')
  }
  const PDF = '/Notes/Paper.pdf'
  const SIDE = '/Notes/Paper.pdf.highlights.json'
  test('is read as words: a PDF’s highlights, a base and a plane', async () => {
    await webInvoke('write_bytes', { path: SIDE, base64: base64('{"v":1,"from":"desktop"}') })
    await webInvoke('write_bytes', { path: '/Notes/Bugs.base', base64: base64('views: []\n') })
    await webInvoke('write_bytes', { path: '/Notes/Board.canvas', base64: base64('{"nodes":[]}') })
    expect(await webInvoke('read_highlights', { path: PDF })).toBe('{"v":1,"from":"desktop"}')
    expect(await read('/Notes/Bugs.base')).toBe('views: []\n')
    expect(await read('/Notes/Board.canvas')).toBe('{"nodes":[]}')
  })
  test('is read back as the bytes of the words written here since', async () => {
    await webInvoke('write_bytes', { path: SIDE, base64: base64('{"v":1,"old":true}') })
    await highlight(PDF, '{"v":1,"new":true}')
    expect(await bytesOf(SIDE)).toBe('{"v":1,"new":true}')
  })
  test('left among the pictures by an earlier build, is read as words', async () => {
    disk.assets.set(SIDE, {
      path: SIDE,
      type: 'application/octet-stream',
      data: base64('{"v":1,"kept":true}'),
      modified: 5,
    })
    expect(await webInvoke('read_highlights', { path: PDF })).toBe('{"v":1,"kept":true}')
    expect(disk.assets.has(SIDE)).toBe(false)
    expect(disk.files.get(SIDE)?.content).toBe('{"v":1,"kept":true}')
  })
  test('a picture is still a picture', async () => {
    await webInvoke('write_bytes', { path: '/Notes/shot.png', base64: 'AAEC' })
    expect(disk.assets.get('/Notes/shot.png')?.data).toBe('AAEC')
    expect(disk.files.has('/Notes/shot.png')).toBe(false)
  })
})
describe('the trash', () => {
  test('a delete stuck between its read and its write, whose turn another window took, keeps what that window put in the trash', async () => {
    await write('/Notes/One.md', 'one')
    await write('/Notes/Two.md', 'two')
    await trash('/Notes/Two.md')
    const theirs = disk.meta.get('trash') ?? ''
    disk.meta.set('trash', '[]')
    const held = new Map<string, { by: string }>()
    vi.stubGlobal('navigator', {
      locks: {
        request(name: string, ...rest: unknown[]) {
          const run = rest.at(-1) as (lock: unknown) => unknown
          if ((rest.length > 1 ? (rest[0] as LockOptions) : {}).ifAvailable) return Promise.resolve(run({ name }))
          const mine = { by: 'a' }
          held.set(name, mine)
          return Promise.resolve(run({ name })).finally(() => {
            if (held.get(name) === mine) held.delete(name)
          })
        },
        query: () => Promise.resolve({ held: [...held].map(([name, { by }]) => ({ name, clientId: by })) }),
      },
    })
    const read = disk.meta.get.bind(disk.meta)
    let taken = false
    vi.spyOn(disk.meta, 'get').mockImplementation((key) => {
      const now = read(key)
      if (key === 'trash' && !taken && held.has('orden:web-trash')) {
        taken = true
        held.set('orden:web-trash', { by: 'b' })
        disk.meta.set('trash', theirs)
      }
      return now
    })
    try {
      await trash('/Notes/One.md')
    } finally {
      vi.restoreAllMocks()
      vi.unstubAllGlobals()
      vi.stubGlobal('localStorage', memoryStorage())
    }
    expect(taken).toBe(true)
    expect((await webInvoke<{ name: string }[]>('list_trash')).map((e) => e.name).sort()).toEqual(['One.md', 'Two.md'])
  })
  test('two deletes at once both land in Recently deleted, and both come back', async () => {
    await write('/Notes/One.md', 'one')
    await write('/Notes/Two.md', 'two')
    const [one, two] = await Promise.all([trash('/Notes/One.md'), trash('/Notes/Two.md')])
    expect(one.id).not.toBe(two.id)
    expect((await webInvoke<{ name: string }[]>('list_trash')).map((e) => e.name).sort()).toEqual(['One.md', 'Two.md'])
    await Promise.all([restore(one.id), restore(two.id)])
    expect(await webInvoke('list_trash')).toEqual([])
    expect(disk.files.get('/Notes/One.md')?.content).toBe('one')
    expect(disk.files.get('/Notes/Two.md')?.content).toBe('two')
  })
  test('a note deleted before its space stays out of a new space of that name', async () => {
    await webInvoke('create_folder', { path: '/Notes' })
    await write('/Notes/Idea.md', 'words')
    const entry = await trash('/Notes/Idea.md')
    await trash('/Notes', 'space')
    await webInvoke('create_folder', { path: '/Notes' })
    await webInvoke('rename_space', { from: '/Notes', name: 'Ideas' })
    expect(await restore(entry.id)).toBe('/Notes/Idea.md')
  })
  test('a note deleted out of a space goes back to the space under its new name', async () => {
    await webInvoke('create_folder', { path: '/Notes' })
    await write('/Notes/Idea.md', 'words')
    const entry = await trash('/Notes/Idea.md')
    await webInvoke('rename_space', { from: '/Notes', name: 'Ideas' })
    expect(await restore(entry.id)).toBe('/Ideas/Idea.md')
  })
  test('holds what was deleted and puts it back where it came from', async () => {
    await write('/Notes/Idea.md', '# Idea')
    const entry = await trash('/Notes/Idea.md')
    expect(paths()).toEqual([`/.trash/${entry.id}/Idea.md`])
    expect(await webInvoke('list_trash')).toMatchObject([{ kind: 'note', name: 'Idea.md' }])
    expect(await restore(entry.id)).toBe('/Notes/Idea.md')
    expect(await read('/Notes/Idea.md')).toBe('# Idea')
    expect(await webInvoke('list_trash')).toEqual([])
  })
  test('remembers which deleted notes sync put there and which the reader did', async () => {
    await write('/Notes/Gone elsewhere.md', 'theirs')
    await write('/Notes/Mine.md', 'mine')
    await trash('/Notes/Gone elsewhere.md', 'note', { arrived: true })
    await trash('/Notes/Mine.md')
    const listed = await webInvoke<{ name: string; arrived?: boolean }[]>('list_trash')
    expect(Object.fromEntries(listed.map((one) => [one.name, one.arrived === true]))).toEqual({
      'Gone elsewhere.md': true,
      'Mine.md': false,
    })
  })
  test('holds a picture, which lives with the assets alone, and puts it back', async () => {
    picture('/Notes/shot.png')
    const entry = await trash('/Notes/shot.png')
    expect(disk.assets.has('/Notes/shot.png')).toBe(false)
    expect(await restore(entry.id)).toBe('/Notes/shot.png')
    expect(disk.assets.has('/Notes/shot.png')).toBe(true)
  })
  test('puts a picture back beside a newer one of the same name, which keeps its bytes', async () => {
    picture('/Notes/shot.png', 'old')
    const entry = await trash('/Notes/shot.png')
    picture('/Notes/shot.png', 'new')
    expect(await restore(entry.id)).toBe('/Notes/shot 2.png')
    expect(disk.assets.get('/Notes/shot.png')?.data).toBe('new')
  })
  test('puts a note back beside the one that took its place', async () => {
    await write('/Notes/Idea.md', 'first')
    const entry = await trash('/Notes/Idea.md')
    await write('/Notes/Idea.md', 'second')
    expect(await restore(entry.id)).toBe('/Notes/Idea 2.md')
    expect(await read('/Notes/Idea.md')).toBe('second')
    expect(await read('/Notes/Idea 2.md')).toBe('first')
  })
  test('says so when what it held is already gone', async () => {
    await write('/Notes/Idea.md', '# Idea')
    const entry = await trash('/Notes/Idea.md')
    await webInvoke('purge_trash', { ids: [entry.id] })
    await expect(restore(entry.id)).rejects.toThrow()
  })
  test('refuses to delete the root, or itself', async () => {
    await expect(trash('/', 'space')).rejects.toThrow()
    await expect(trash('/.trash', 'space')).rejects.toThrow()
  })
  test('reads a manifest nothing can be made of as an empty one', async () => {
    for (const held of ['', 'not json', '{"id":"1"}', '42', 'null']) {
      disk.meta.set('trash', held)
      expect(await webInvoke('list_trash'), held).toEqual([])
    }
    disk.meta.set(
      'trash',
      JSON.stringify([
        { id: '1', kind: 'note', name: 'a.md', from: '/Notes/a.md', trashedAt: 1 },
        null,
        { id: '2', name: 'b.md' },
        { id: '3', kind: 'note', name: 'c.md', from: '/Notes/c.md', trashedAt: '3' },
      ]),
    )
    expect(await webInvoke<{ id: string }[]>('list_trash')).toEqual([
      { id: '1', kind: 'note', name: 'a.md', from: '/Notes/a.md', trashedAt: 1 },
    ])
  })
  test('writing to a manifest nothing can be made of does not lose the note', async () => {
    disk.meta.set('trash', 'not json')
    await write('/Notes/Idea.md', '# Idea')
    const entry = await trash('/Notes/Idea.md')
    expect(await webInvoke('list_trash')).toMatchObject([{ id: entry.id, name: 'Idea.md' }])
    expect(await restore(entry.id)).toBe('/Notes/Idea.md')
  })
})
describe('the tree', () => {
  test('holds folders before notes, and each sorted by name', async () => {
    await write('/Notes/b.md')
    await write('/Notes/a.md')
    await write('/Notes/Work/c.md')
    const tree = await treeOf()
    expect(tree.children.map((one) => one.name)).toEqual(['Work', 'a.md', 'b.md'])
  })
  test('shows a notebook, which is a file in the space like any other', async () => {
    await write('/Notes/Journal.pages')
    await write('/Notes/Board.canvas')
    await write('/Notes/a.md')
    const tree = await treeOf()
    expect(tree.children.map((one) => one.name)).toEqual(['a.md', 'Board.canvas', 'Journal.pages'])
  })
  test('lists a file of every kind a tab can hold', async () => {
    const one: Record<Exclude<Opener, 'pdf' | 'html'>, string> = {
      note: 'a.md',
      web: 'Docs.url',
      pages: 'Journal.pages',
      canvas: 'Board.canvas',
      view: 'Bugs.base',
      chat: 'Team.chat',
      term: 'Build.term',
    }
    for (const [kind, name] of Object.entries(one)) {
      expect(
        openerFor(name, () => false),
        name,
      ).toBe(kind)
      await write(`/Notes/${name}`, '{}')
    }
    const tree = await treeOf()
    expect(tree.children.map((child) => child.name).sort()).toEqual(Object.values(one).sort())
  })
  test('lists an HTML file on the desktop, which opens it in a web tab, and not on the web, which cannot', async () => {
    await write('/Notes/a.md')
    await write('/Notes/Site.html')
    await write('/Notes/Old.htm')
    expect((await treeOf()).children.map((one) => one.name)).toEqual(['a.md'])
    desk.yes = true
    try {
      expect((await treeOf()).children.map((one) => one.name)).toEqual(['a.md', 'Old.htm', 'Site.html'])
    } finally {
      desk.yes = false
    }
  })
  test('keeps an empty folder alive through its marker, and shows no marker', async () => {
    await webInvoke('create_folder', { path: '/Notes/Empty' })
    const tree = await treeOf()
    expect(tree.children.map((one) => one.name)).toEqual(['Empty'])
    expect(tree.children[0]?.children).toEqual([])
  })
  test('leaves out hidden notes unless asked for them', async () => {
    await write('/Notes/.private.md')
    await write('/Notes/a.md')
    const shown = await treeOf()
    expect(shown.children.map((one) => one.name)).toEqual(['a.md'])
    const all = await treeOf({ options: { showHidden: true } })
    expect(all.children.map((one) => one.name)).toEqual(['.private.md', 'a.md'])
  })
  test('lists the PDFs beside the notes, and nothing else', async () => {
    await write('/Notes/a.md')
    picture('/Notes/paper.pdf', '', 'application/pdf')
    picture('/Notes/shot.png', '')
    await write('/Notes/paper.pdf.highlights.json', '{}')
    const tree = await treeOf()
    expect(tree.children.map((one) => one.name)).toEqual(['a.md', 'paper.pdf'])
    const every = await treeOf({ options: { every: true } })
    expect(every.children.map((one) => one.name)).toEqual([
      'a.md',
      'paper.pdf',
      'paper.pdf.highlights.json',
      'shot.png',
    ])
    await expect(webInvoke('read_note', { path: '/Notes/shot.png' })).rejects.toThrow()
  })
})
describe("a notebook's paper", () => {
  const note = '/Notes/Lecture.pages'
  const paper = '/Notes/Lecture.pages.pdf'
  const held = (path: string) => ({ path, type: 'application/pdf', data: 'JVBERg==', modified: 1 })
  beforeEach(async () => {
    await write(note, '{}')
    disk.assets.set(paper, held(paper))
  })
  test('is not listed beside the note, and is once the note has gone', async () => {
    const names = async (options?: { papers?: boolean }) => (await treeOf({ options })).children.map((one) => one.name)
    expect(await names()).toEqual(['Lecture.pages'])
    expect(await names({ papers: true })).toEqual(['Lecture.pages', 'Lecture.pages.pdf'])
    disk.files.delete(note)
    expect(await names()).toEqual(['Lecture.pages.pdf'])
  })
  test('follows the note when it is renamed, with its highlights', async () => {
    await highlight(paper, '{"version":1}')
    await rename(note, '/Notes/Week 1.pages')
    expect(disk.assets.has(paper)).toBe(false)
    expect(disk.assets.get('/Notes/Week 1.pages.pdf')?.data).toBe('JVBERg==')
    expect(disk.files.has('/Notes/Week 1.pages.pdf.highlights.json')).toBe(true)
  })
  test('follows the note when sync moves it, and leaves its highlights', async () => {
    await highlight(paper, '{"version":1}')
    await rename(note, '/Notes/Week 1.pages', { alone: true })
    expect(disk.files.has('/Notes/Week 1.pages')).toBe(true)
    expect(disk.assets.has(paper)).toBe(false)
    expect(disk.assets.get('/Notes/Week 1.pages.pdf')?.data).toBe('JVBERg==')
    expect(disk.files.has('/Notes/Lecture.pages.pdf.highlights.json')).toBe(true)
    expect(disk.files.has('/Notes/Week 1.pages.pdf.highlights.json')).toBe(false)
  })
  test('is never taken from somebody else, however the note moves', async () => {
    disk.assets.set('/Notes/Report.pages.pdf', held('/Notes/Report.pages.pdf'))
    for (const alone of [false, true])
      await expect(rename(note, '/Notes/Report.pages', { alone })).rejects.toThrow('already there')
  })
  test('goes to the trash and comes back with it', async () => {
    const entry = await trash(note)
    expect(disk.assets.has(paper)).toBe(false)
    await restore(entry.id)
    expect(disk.assets.get(paper)?.data).toBe('JVBERg==')
  })
  test('goes to the trash with the note when sync deletes it, without its highlights', async () => {
    await highlight(paper, '{"version":1}')
    await trash(note, 'note', { alone: true })
    expect(disk.files.has(note)).toBe(false)
    expect(disk.assets.has(paper)).toBe(false)
    expect(disk.files.has('/Notes/Lecture.pages.pdf.highlights.json')).toBe(true)
  })
  test('is copied with it, and goes when it goes', async () => {
    await copy(note, '/Notes/Lecture copy.pages')
    expect(disk.assets.has('/Notes/Lecture copy.pages.pdf')).toBe(true)
    expect(disk.assets.has(paper)).toBe(true)
    await webInvoke('delete_note', { path: '/Notes/Lecture copy.pages' })
    expect(disk.assets.has('/Notes/Lecture copy.pages.pdf')).toBe(false)
    expect(disk.assets.has(paper)).toBe(true)
  })
  test('is where a PDF beside the note goes when sync holds it there', async () => {
    disk.assets.delete(paper)
    disk.assets.set('/Notes/Lecture.pdf', held('/Notes/Lecture.pdf'))
    await rename('/Notes/Lecture.pdf', paper, { hold: true })
    expect(disk.assets.has(paper)).toBe(true)
    expect(disk.assets.has('/Notes/Lecture.pdf')).toBe(false)
  })
})
describe("a PDF's highlights", () => {
  const pdf = '/Notes/paper.pdf'
  const sidecar = '/Notes/paper.pdf.highlights.json'
  test('are written beside it and read back', async () => {
    await highlight(pdf, '{"version":1}')
    expect(disk.files.get(sidecar)?.content).toBe('{"version":1}')
    expect(await webInvoke<string>('read_highlights', { path: pdf })).toBe('{"version":1}')
  })
  test('read as nothing for a PDF nobody has marked', async () => {
    expect(await webInvoke<string>('read_highlights', { path: pdf })).toBe('')
  })
  test('take the file with them once the last one is gone', async () => {
    await highlight(pdf, '{"version":1}')
    await highlight(pdf, '')
    expect(disk.files.has(sidecar)).toBe(false)
  })
  test('follow the PDF when it moves, since a folder rename takes both stores', async () => {
    picture(pdf, '', 'application/pdf')
    await highlight(pdf, '{"version":1}')
    await rename('/Notes', '/Reading')
    expect(disk.assets.has('/Reading/paper.pdf')).toBe(true)
    expect(disk.files.has('/Reading/paper.pdf.highlights.json')).toBe(true)
  })
  test('follow a PDF renamed on its own, which is a row of the asset store alone', async () => {
    picture(pdf, '', 'application/pdf')
    await highlight(pdf, '{"version":1}')
    await rename(pdf, '/Notes/paper.pages.pdf')
    expect(disk.assets.has('/Notes/paper.pages.pdf')).toBe(true)
    expect(disk.assets.has(pdf)).toBe(false)
    expect(disk.files.has('/Notes/paper.pages.pdf.highlights.json')).toBe(true)
    expect(disk.files.has(sidecar)).toBe(false)
  })
  test('stay where they are when sync moves the PDF alone', async () => {
    picture(pdf, '', 'application/pdf')
    await highlight('/Notes/moved.pdf', '{"version":2}')
    await highlight(pdf, '{"version":1}')
    await rename(pdf, '/Notes/moved.pdf', { alone: true })
    expect(disk.assets.has('/Notes/moved.pdf')).toBe(true)
    expect(disk.files.get(sidecar)?.content).toBe('{"version":1}')
    expect(disk.files.get('/Notes/moved.pdf.highlights.json')?.content).toBe('{"version":2}')
  })
  test('stay where they are when sync deletes the PDF', async () => {
    picture(pdf, '', 'application/pdf')
    await highlight(pdf, '{"version":1}')
    await trash(pdf, 'note', { alone: true })
    expect(disk.assets.has(pdf)).toBe(false)
    expect(disk.files.get(sidecar)?.content).toBe('{"version":1}')
  })
  test('are rejoined by their PDF when sync deleted the two apart and they came back first', async () => {
    picture(pdf, '', 'application/pdf')
    await highlight(pdf, '{"version":1}')
    const paper = await trash(pdf, 'note', { alone: true })
    const marks = await trash(sidecar, 'note', { alone: true })
    await restore(marks.id)
    expect(await restore(paper.id)).toBe(pdf)
    expect(disk.files.get(sidecar)?.content).toBe('{"version":1}')
  })
  test('go when the PDF goes', async () => {
    picture(pdf, '', 'application/pdf')
    await highlight(pdf, '{"version":1}')
    await webInvoke('delete_note', { path: pdf })
    expect(disk.assets.has(pdf)).toBe(false)
    expect(disk.files.has(sidecar)).toBe(false)
  })
  test('belong to a PDF and to nothing else', async () => {
    await expect(webInvoke('read_highlights', { path: '/Notes/Idea.md' })).rejects.toThrow()
    await expect(highlight('/Notes/Idea.md', '{}')).rejects.toThrow()
  })
})
describe('a notebook and a PDF of its paper’s name', () => {
  const pdf = (path: string) => webInvoke('write_bytes', { path, base64: btoa('%PDF mine') })
  beforeEach(async () => {
    await write('/Notes/A/Report.pages', '{}')
    await pdf('/Notes/B/Report.pages.pdf')
    await write('/Notes/B/Blank.pages', '{}')
    await pdf('/Notes/B/slides.pdf')
  })
  test('a notebook is not renamed or copied where its paper would go', async () => {
    for (const command of ['rename_note', 'copy_path']) {
      await expect(
        webInvoke(command, { from: '/Notes/A/Report.pages', to: '/Notes/B/Report.pages' }),
        command,
      ).rejects.toThrow(/already there/)
    }
    expect(disk.files.has('/Notes/A/Report.pages')).toBe(true)
    expect(disk.files.has('/Notes/B/Report.pages')).toBe(false)
  })
  test('nor a PDF where a notebook would take it for its paper', async () => {
    for (const command of ['rename_note', 'copy_path']) {
      await expect(
        webInvoke(command, { from: '/Notes/B/slides.pdf', to: '/Notes/B/Blank.pages.pdf' }),
        command,
      ).rejects.toThrow(/already there/)
    }
    expect(disk.assets.has('/Notes/B/slides.pdf')).toBe(true)
    expect(disk.assets.has('/Notes/B/Blank.pages.pdf')).toBe(false)
  })
  test('unless it is a PDF being turned into its notebook, which says so', async () => {
    await rename('/Notes/B/slides.pdf', '/Notes/B/Blank.pages.pdf', { hold: true })
    expect(disk.assets.has('/Notes/B/Blank.pages.pdf')).toBe(true)
  })
})
describe('a pasted picture', () => {
  const save = (notePath: string, folder: string) =>
    webInvoke<string>('save_asset', { notePath, folder, name: 'pic.png', bytes: [1, 2, 3] })
  test('goes in the folder the window asked for and is named relative to the note', async () => {
    expect(await save('/Notes/Read me.md', 'assets')).toBe('assets/pic.png')
    expect([...disk.assets.keys()]).toEqual(['/Notes/assets/pic.png'])
  })
  test('lands beside the note when no folder is named', async () => {
    expect(await save('/Notes/Read me.md', '')).toBe('pic.png')
    expect([...disk.assets.keys()]).toEqual(['/Notes/pic.png'])
  })
  test('climbs to the space’s own assets folder from a note further down', async () => {
    expect(await save('/Notes/Work/Plan.md', '../assets')).toBe('../assets/pic.png')
    expect([...disk.assets.keys()]).toEqual(['/Notes/assets/pic.png'])
  })
  test('goes in a folder named after the note', async () => {
    expect(await save('/Notes/Read me.md', 'Read me')).toBe('Read me/pic.png')
    expect([...disk.assets.keys()]).toEqual(['/Notes/Read me/pic.png'])
  })
  test('refuses a folder that climbs out of the space', async () => {
    await expect(save('/Notes/Read me.md', '../../elsewhere')).rejects.toThrow()
    await expect(save('/Notes/Work/Plan.md', '../../Other/assets')).rejects.toThrow()
    expect([...disk.assets.keys()]).toEqual([])
  })
  test('steps aside from a name a notebook would take for its paper', async () => {
    await write('/Notes/Report.pages', '{}')
    const written = await webInvoke<string>('save_asset', {
      notePath: '/Notes/Read me.md',
      folder: '',
      name: 'Report.pages.pdf',
      bytes: [1],
    })
    expect(written).toBe('Report.pages 2.pdf')
    expect([...disk.assets.keys()]).toEqual(['/Notes/Report.pages 2.pdf'])
  })
  const drop = (name: string, bytes = [1]) =>
    webInvoke<string>('save_asset', { notePath: '/Notes/Read me.md', folder: '', name, bytes })
  test('keeps both of two pictures of one name', async () => {
    expect(await drop('scan.pdf', [1])).toBe('scan.pdf')
    expect(await drop('scan.pdf', [2])).toBe('scan 2.pdf')
    expect(await drop('scan.pdf', [2])).toBe('scan 2.pdf')
    expect(disk.assets.size).toBe(2)
  })
  test('is a copy of its own each time when it is edited in place, though the bytes are the same', async () => {
    const fresh = () =>
      webInvoke<string>('save_asset', {
        notePath: '/Notes/Read me.md',
        folder: '',
        name: 'scan.pdf',
        bytes: [1],
        fresh: true,
      })
    expect(await fresh()).toBe('scan.pdf')
    expect(await fresh()).toBe('scan 2.pdf')
    expect(disk.assets.size).toBe(2)
  })
  test('is the one copy dropped twice, wherever it stepped aside to', async () => {
    await write('/Notes/Report.pages', '{}')
    expect(await drop('Report.pages.pdf')).toBe('Report.pages 2.pdf')
    expect(await drop('Report.pages.pdf')).toBe('Report.pages 2.pdf')
  })
  test('steps past leftover highlights and a device name', async () => {
    await write('/Notes/X.pdf.highlights.json', '[]')
    expect(await drop('X.pdf')).toBe('X 2.pdf')
    expect(await drop('CON.png')).toBe('_CON.png')
  })
  test('never names a folder with a slash in its name', async () => {
    expect(await drop('a/b.png')).toBe('a-b.png')
    expect([...disk.assets.keys()]).toEqual(['/Notes/a-b.png'])
  })
  test('keeps the folder an older build wrote when none is sent', async () => {
    const written = await webInvoke<string>('save_asset', {
      notePath: '/Notes/Read me.md',
      name: 'pic.png',
      bytes: [1],
    })
    expect(written).toBe('assets/pic.png')
  })
})
describe('installed themes', () => {
  test('an empty store holds none', async () => {
    expect(await webInvoke('list_themes')).toEqual([])
  })
  test('a written theme is listed, read back, and taken away again', async () => {
    const path = await webInvoke<string>('write_theme', {
      id: 'warm-paper',
      css: '/*! orden-theme */',
    })
    expect(await webInvoke('list_themes')).toEqual([{ id: 'file:warm-paper', name: 'Warm paper', path }])
    expect(await webInvoke('read_theme', { path })).toBe('/*! orden-theme */')
    await webInvoke('remove_theme', { id: 'warm-paper' })
    expect(await webInvoke('list_themes')).toEqual([])
  })
  test('a second write replaces the first, as a file would', async () => {
    await webInvoke('write_theme', { id: 'mono', css: 'one' })
    await webInvoke('write_theme', { id: 'mono', css: 'two' })
    expect(await webInvoke('list_themes')).toHaveLength(1)
    expect(await webInvoke('read_theme', { path: 'themes/mono.css' })).toBe('two')
  })
  test('an id that is not one never becomes a key', async () => {
    for (const id of ['../custom', 'Mono', 'a b', '']) {
      await expect(webInvoke('write_theme', { id, css: 'x' })).rejects.toThrow()
    }
    expect(await webInvoke('list_themes')).toEqual([])
  })
  test('a theme that is not there reads as nothing rather than throwing', async () => {
    expect(await webInvoke('read_theme', { path: 'themes/nothing.css' })).toBe('')
  })
  test('comes back with its stamp, which is what the dropdown reads its name from', async () => {
    const css = stamped({ id: 'rose', name: 'Rose', author: 'Orden', version: '2.0.0' }, ':root {}')
    await webInvoke('write_theme', { id: 'rose', css })
    const listed = await webInvoke<{ id: string; path: string }[]>('list_themes')
    expect(listed).toHaveLength(1)
    const read = await webInvoke<string>('read_theme', { path: listed[0]?.path ?? '' })
    expect(stampOf(read)).toEqual({ id: 'rose', name: 'Rose', author: 'Orden', version: '2.0.0' })
  })
})
test('the stamp of a file counts its bytes, so sync knows one too large to send (lxorb/orden-issues#2376)', async () => {
  await webInvoke('write_bytes', { path: '/Notes/a.png', bytes: new Uint8Array(4).fill(200) })
  await webInvoke('write_note', { path: '/Notes/Idea.md', content: 'für' })
  for (const path of ['/Notes/a.png', '/Notes/Idea.md']) {
    expect(await webInvoke('file_stamp', { path })).toMatchObject({ len: 4 })
  }
  expect(await webInvoke('file_stamp', { path: '/Notes' })).toBeNull()
})
describe('what the browser cannot do', () => {
  test('answers the shape that makes the app hide the feature', async () => {
    expect(await webInvoke('has_pandoc')).toBe(false)
    expect(await webInvoke('theme_dir')).toBe('')
  })
  test('says so outright for a command nobody has stood in for', async () => {
    await expect(webInvoke('open_the_pod_bay_doors')).rejects.toThrow()
  })
})
describe('the welcome note', () => {
  test('is written on a first visit', async () => {
    await seed()
    expect(await read(WELCOME_PATH)).toBe(WELCOME)
  })
  test('is not written twice, even with nothing left on the disk', async () => {
    await seed()
    disk.files.clear()
    await seed()
    expect(paths()).toEqual([])
  })
  test('is not written to a device that already had notes', async () => {
    await write('/Notes/Mine.md', 'my own')
    await seed()
    expect(paths()).toEqual(['/Notes/Mine.md'])
    expect(seedSpaceRoot()).toBeNull()
  })
  test('marks the space it went into as the default one', async () => {
    await seed()
    const listed = await webInvoke<{ name: string; path: string }[]>('list_spaces')
    expect(listed.map((one) => one.path)).toEqual([seedSpaceRoot()])
  })
  test('and that device is not seeded later either, once it is empty', async () => {
    await write('/Notes/Mine.md', 'my own')
    await seed()
    disk.files.clear()
    await seed()
    expect(paths()).toEqual([])
  })
  test('asks the store that survives a launch, where there is one', async () => {
    let kept = false
    rememberSeedIn({
      read: () => Promise.resolve(kept),
      write: () => {
        kept = true
        return Promise.resolve()
      },
    })
    await seed()
    expect(kept).toBe(true)
    localStorage.clear()
    disk.files.clear()
    await seed()
    expect(paths()).toEqual([])
  })
})
describe('reading a whole space for the link index', () => {
  const MANY = 150
  test('answers every note in the space, in path order, however many chunks it took', async () => {
    for (let at = 0; at < MANY; at++) {
      await write(`/Notes/note-${String(at).padStart(3, '0')}.md`, `# ${at}\n\nsee [[note-000]]\n`)
    }
    const found = await scan()
    expect(found.notes).toHaveLength(MANY)
    expect(found.notes[0]?.path).toBe('note-000.md')
    expect(found.notes.at(-1)?.path).toBe(`note-${String(MANY - 1).padStart(3, '0')}.md`)
    expect(found.notes[5]?.links).toHaveLength(1)
  })
  test('does not find the links of a note whose place now holds bytes that are not words (#2263)', async () => {
    await write('/Notes/N.md', 'see [[Other]]\n')
    await webInvoke('write_bytes', { path: '/Notes/N.md', base64: '//4=' })
    expect((await scan()).notes.map((one) => one.path)).not.toContain('N.md')
  })
  test('leaves out the scaffolding and keeps the files beside the notes', async () => {
    await write('/Notes/Idea.md', '# idea')
    await write('/Notes/Deep/.keep', '')
    await write('/Notes/paper.pdf.highlights.json', '{}')
    await webInvoke('save_asset', {
      notePath: '/Notes/Idea.md',
      folder: 'pictures',
      name: 'shot.png',
      bytes: [1, 2, 3],
    })
    const found = await scan()
    expect(found.notes.map((one) => one.path)).toEqual(['Idea.md'])
    expect(found.files).toEqual(['pictures/shot.png'])
  })
  test("leaves the app's own files out, the inbox among them, as the crate's scan does", async () => {
    await write('/Notes/Idea.md', '[[Plan]]')
    await write('/Notes/.Inbox.md', '- [ ] buy eggs [[Idea]]')
    await write('/Notes/.orden/Draft.md', 'x')
    await write('/Notes/.orden/shot.png', '')
    const found = await scan()
    expect(found.notes.map((one) => one.path)).toEqual(['Idea.md'])
    expect(found.files).toEqual([])
  })
  test('reads a chunk of about the same length at a time, and a long file on its own', async () => {
    const page = 'the wind was steady and the ink took its time. '.repeat(90)
    for (let at = 0; at < 300; at++) {
      await write(`/Notes/note-${String(at).padStart(3, '0')}.md`, `# ${at}\n\n${page}`)
    }
    const plane = JSON.stringify({ nodes: [], orden: { ink: [], padding: 'x'.repeat(3_000_000) } })
    await write('/Notes/note-150.canvas', plane)
    disk.planes.delete('/Notes/note-150.canvas')
    await scan()
    const lengths = disk.reads.map((rows) => rows.reduce((sum, row) => sum + row.content.length, 0))
    for (const [at, rows] of disk.reads.entries()) {
      if (rows.length > 1) expect(lengths[at]).toBeLessThanOrEqual(SCANNED_AT_ONCE)
    }
    const alone = disk.reads.find((rows) => rows.some((row) => row.path.endsWith('.canvas')))
    expect(alone?.map((row) => row.path)).toEqual(['/Notes/note-150.canvas'])
    expect(disk.reads.flat()).toHaveLength(301)
  })
  test('a listing that does not know how long its files are is read as it always was', async () => {
    disk.sized.yes = false
    for (let at = 0; at < 300; at++) {
      await write(`/Notes/note-${String(at).padStart(3, '0')}.md`, `# ${at}`)
    }
    await scan()
    expect(disk.reads.map((rows) => rows.length)).toEqual([128, 128, 44])
  })
  test('and learns them as it reads, so the next scan is read by length', async () => {
    disk.sized.yes = false
    const page = 'the wind was steady and the ink took its time. '.repeat(90)
    for (let at = 0; at < 300; at++) {
      await write(`/Notes/note-${String(at).padStart(3, '0')}.md`, `# ${at}\n\n${page}`)
    }
    await scan()
    expect(disk.learnt.size).toBe(300)
    disk.reads.length = 0
    await scan()
    const lengths = disk.reads.map((rows) => rows.reduce((all, row) => all + row.content.length, 0))
    for (const length of lengths) expect(length).toBeLessThanOrEqual(SCANNED_AT_ONCE)
  })
  const drawn = (icon: string) =>
    JSON.stringify({
      nodes: [{ id: 'a', type: 'file', x: 0, y: 0, width: 1, height: 1, file: 'note-001.md' }],
      edges: [],
      orden: { version: 1, icon, ink: [{ id: 's', points: [] }], padding: 'x'.repeat(100_000) },
    })
  test('never reads a plane whose listing says what the index wants of it', async () => {
    for (let at = 0; at < 20; at++) await write(`/Notes/note-${String(at).padStart(3, '0')}.md`)
    await write('/Notes/note-005.canvas', drawn('rocket'))
    await write('/Notes/Book.pages', JSON.stringify({ nodes: [], padding: 'x'.repeat(100_000) }))
    const found = await scan()
    const read = disk.reads.flat().map((row) => row.path)
    expect(read).not.toContain('/Notes/note-005.canvas')
    expect(read).not.toContain('/Notes/Book.pages')
    expect(read).toHaveLength(20)
    const plane = found.notes.find((one) => one.path === 'note-005.canvas')
    expect(plane?.icon).toBe('rocket')
    expect(plane?.links.map((link) => link.target)).toEqual(['/note-001.md'])
    expect(found.files.sort()).toEqual(['Book.pages', 'note-005.canvas'])
  })
  test('keeps a canvas read afresh among the files, so a link to it reaches it', async () => {
    await write('/Notes/a.md', 'see [[Board.canvas]]')
    await write('/Notes/Board.canvas', JSON.stringify({ nodes: [], edges: [] }))
    disk.planes.delete('/Notes/Board.canvas')
    const found = await scan()
    expect(found.files).toEqual(['Board.canvas'])
  })
  test('reads a notebook written before as a plane, and keeps it among the files', async () => {
    await write('/Notes/Idea.md', '# idea')
    const card = { id: 'a', type: 'file', x: 0, y: 0, width: 1, height: 1, file: 'Idea.md' }
    await write('/Notes/Book.pages', JSON.stringify({ nodes: [card], edges: [] }))
    disk.planes.delete('/Notes/Book.pages')
    const found = await scan()
    const book = found.notes.find((one) => one.path === 'Book.pages')
    expect(book?.links.map((link) => link.target)).toEqual(['/Idea.md'])
    expect(found.files).toEqual(['Book.pages'])
  })
  test('reads a plane written before once, and learns what it wants of it', async () => {
    await write('/Notes/Idea.md', '# idea')
    await write('/Notes/Board.canvas', drawn('rocket'))
    disk.planes.delete('/Notes/Board.canvas')
    await scan()
    expect(disk.reads.flat().map((row) => row.path)).toContain('/Notes/Board.canvas')
    expect(disk.planes.get('/Notes/Board.canvas')).toMatchObject({ icon: 'rocket' })
    disk.reads.length = 0
    const found = await scan()
    expect(disk.reads.flat().map((row) => row.path)).toEqual(['/Notes/Idea.md'])
    expect(found.notes.find((one) => one.path === 'Board.canvas')?.icon).toBe('rocket')
  })
  test('a space nothing is in answers nothing', async () => {
    await write('/Other/Idea.md', '# elsewhere')
    const found = await scan()
    expect(found).toEqual({ notes: [], files: [] })
  })
})
describe('a note kept away', () => {
  function away(offline = { yes: false }, paths = ['/Notes/Plan.md']) {
    const asked: string[] = []
    keptAway.keep(
      paths.map((path, at) => ({ id: `n${String(at + 1)}`, path, size: 12, modified: 5 })),
      (path) => {
        asked.push(path)
        if (offline.yes) return Promise.resolve(false)
        for (const one of paths.filter((each) => each === path || each.startsWith(`${path}/`))) {
          disk.files.set(one, { path: one, content: 'Ship Monday', created: 5, modified: 5 })
        }
        return Promise.resolve(true)
      },
    )
    return asked
  }
  test('keeps a canvas and a notebook among the files, so links to them reach them', async () => {
    away({ yes: true }, ['/Notes/Board.canvas', '/Notes/Book.pages', '/Notes/Plan.md'])
    await write('/Notes/a.md', 'see [[Board.canvas]] and [[Book.pages]]')
    const found = await scan()
    expect(found.files).toEqual(['Board.canvas', 'Book.pages'])
  })
  test('of a folder are fetched together, in one ask, before the folder goes to Recently deleted', async () => {
    const asked = away({ yes: false }, ['/Notes/Plan.md', '/Notes/Deep/Idea.md', '/Other/x.md'])
    const entry = await trash('/Notes', 'folder')
    expect(asked).toEqual(['/Notes'])
    expect(keptAway.under('/Notes')).toEqual([])
    expect(keptAway.at('/Other/x.md')).not.toBeNull()
    await restore(entry.id)
    expect(disk.files.get('/Notes/Deep/Idea.md')?.content).toBe('Ship Monday')
  })
  test('is listed with its cloud, and counts as there', async () => {
    await write('/Notes/Idea.md', 'idea')
    away()
    const tree = await treeOf()
    expect(tree.children.map((one) => [one.path, one.evicted === true])).toEqual([
      ['/Notes/Idea.md', false],
      ['/Notes/Plan.md', true],
    ])
    expect(await webInvoke('path_exists', { path: '/Notes/Plan.md' })).toBe(true)
    expect(await webInvoke('path_exists', { path: '/Notes' })).toBe(true)
    expect(await webInvoke('list_spaces')).toEqual([{ name: 'Notes', path: '/Notes' }])
  })
  test('is not there for the engine, which reads the rows as they are', async () => {
    const asked = away()
    const tree = await treeOf({ raw: true })
    expect(tree.children).toEqual([])
    expect(await webInvoke('path_exists', { path: '/Notes/Plan.md', raw: true })).toBe(false)
    await expect(webInvoke('read_note', { path: '/Notes/Plan.md', raw: true })).rejects.toThrow()
    expect(asked).toEqual([])
  })
  test("is not there for the engine's disk, which writes its words where it was listed", async () => {
    const asked = away()
    const { appWorld } = await import('../../../sync-client/src/app-world')
    const written: string[] = []
    const world = appWorld(() => null, {
      written: (path: string) => void written.push(path),
      holdingWrites: (_from: string, run: () => Promise<void>) => run(),
    } as unknown as Parameters<typeof appWorld>[1])
    expect(await world.disk.exists('/Notes/Plan.md')).toBe(false)
    expect(await world.disk.exists('/Notes')).toBe(false)
    expect(await world.disk.look('/Notes/Plan.md')).toEqual({ kind: 'gone' })
    expect(await world.list?.('/Notes')).toEqual([])
    await world.disk.write('/Notes/Plan.md', 'Ship Monday', { kind: 'gone' })
    expect(disk.files.get('/Notes/Plan.md')?.content).toBe('Ship Monday')
    expect(written).toEqual(['/Notes/Plan.md'])
    expect(asked).toEqual([])
  })
  test("is no name in the way of the engine's move, which another device's tree made", async () => {
    const asked = away()
    await write('/Notes/Other.md', 'other')
    const { appWorld } = await import('../../../sync-client/src/app-world')
    const world = appWorld(() => null, {
      holdingWrites: (_path: string, run: () => Promise<void>) => run(),
      moved: () => Promise.resolve(),
    } as unknown as Parameters<typeof appWorld>[1])
    await world.disk.move('/Notes/Other.md', '/Notes/Plan.md', 'file')
    expect(disk.files.get('/Notes/Plan.md')?.content).toBe('other')
    expect(disk.files.has('/Notes/Other.md')).toBe(false)
    expect(asked).toEqual([])
  })
  test('is fetched when it is read, and read like any other from then on', async () => {
    const asked = away()
    expect(await read('/Notes/Plan.md')).toBe('Ship Monday')
    expect(await read('/Notes/Plan.md')).toBe('Ship Monday')
    expect(asked).toEqual(['/Notes/Plan.md'])
    expect(keptAway.at('/Notes/Plan.md')).toBeNull()
  })
  test('offline, says it is not here rather than that it is not anywhere', async () => {
    away({ yes: true })
    await expect(read('/Notes/Plan.md')).rejects.toThrow(NOT_HERE)
    expect(keptAway.offline).toBe(true)
    expect(keptAway.at('/Notes/Plan.md')).not.toBeNull()
  })
  test('is renamed with no row to move, and no name is given out over it', async () => {
    const asked = away()
    await rename('/Notes/Plan.md', '/Notes/Later.md')
    expect(asked).toEqual([])
    await write('/Notes/Other.md', 'other')
    await expect(rename('/Notes/Other.md', '/Notes/Plan.md')).rejects.toThrow('something already lives there')
  })
  test('moved to another space only once its words are here, and offline is left where it was', async () => {
    const offline = { yes: true }
    away(offline)
    await expect(rename('/Notes/Plan.md', '/Work/Plan.md')).rejects.toThrow(NOT_HERE)
    expect(keptAway.at('/Notes/Plan.md')).not.toBeNull()
    expect(disk.files.has('/Work/Plan.md')).toBe(false)
    offline.yes = false
    expect(await read('/Notes/Plan.md')).toBe('Ship Monday')
    await rename('/Notes/Plan.md', '/Work/Plan.md')
    expect(disk.files.get('/Work/Plan.md')?.content).toBe('Ship Monday')
    expect(disk.files.has('/Notes/Plan.md')).toBe(false)
  })
  test('is fetched before it is copied, and a copy offline is refused', async () => {
    const offline = { yes: true }
    away(offline)
    await expect(copy('/Notes/Plan.md', '/Notes/Copy.md')).rejects.toThrow(NOT_HERE)
    expect(disk.files.has('/Notes/Copy.md')).toBe(false)
    offline.yes = false
    await copy('/Notes', '/Copied')
    expect(disk.files.get('/Copied/Plan.md')?.content).toBe('Ship Monday')
  })
  test('is fetched before the app writes over it, and offline the write is refused', async () => {
    const offline = { yes: true }
    const asked = away(offline)
    await expect(write('/Notes/Plan.md', 'Ship Friday')).rejects.toThrow(NOT_HERE)
    expect(disk.files.has('/Notes/Plan.md')).toBe(false)
    offline.yes = false
    await write('/Notes/Plan.md', 'Ship Friday')
    expect(disk.files.get('/Notes/Plan.md')?.content).toBe('Ship Friday')
    expect(asked).toEqual(['/Notes/Plan.md', '/Notes/Plan.md'])
  })
  test("is written where the engine's disk puts it, with nothing fetched", async () => {
    const asked = away()
    await webInvoke('write_note', { path: '/Notes/Plan.md', content: 'Ship Monday', arrived: true })
    expect(disk.files.get('/Notes/Plan.md')?.content).toBe('Ship Monday')
    expect(asked).toEqual([])
  })
  test('is something there for a write that saw nothing, but not for the engine, whose own look sees no file', async () => {
    away()
    const over = { path: '/Notes/Plan.md', content: 'Ship Friday', was: 'none', arrived: true }
    expect(await webInvoke('write_note', over)).toBe('changed')
    expect(await webInvoke('write_note', { ...over, raw: true })).toBeNull()
    expect(disk.files.get('/Notes/Plan.md')?.content).toBe('Ship Friday')
  })
  test('is fetched before the folder holding it goes to Recently deleted, and offline the folder stays', async () => {
    const offline = { yes: true }
    away(offline)
    await write('/Notes/Idea.md', 'idea')
    await expect(trash('/Notes', 'folder')).rejects.toThrow(NOT_HERE)
    expect(disk.files.has('/Notes/Idea.md')).toBe(true)
    offline.yes = false
    const entry = await trash('/Notes', 'folder')
    expect(disk.files.has('/Notes/Idea.md')).toBe(false)
    await restore(entry.id)
    expect(disk.files.get('/Notes/Plan.md')?.content).toBe('Ship Monday')
    expect(disk.files.get('/Notes/Idea.md')?.content).toBe('idea')
  })
  test('of a space the account no longer gives back is let go, and the space still goes to Recently deleted with what this device holds', async () => {
    const asked = away({ yes: true }, ['/Notes/Plan.md', '/Notes/Deep/Idea.md', '/Other/x.md'])
    await write('/Notes/Idea.md', 'idea')
    const entry = await trash('/Notes', 'space')
    expect(asked).toEqual(['/Notes'])
    expect(keptAway.under('/Notes')).toEqual([])
    expect(keptAway.at('/Other/x.md')).not.toBeNull()
    expect(disk.files.has('/Notes/Idea.md')).toBe(false)
    expect(await webInvoke('path_exists', { path: '/Notes' })).toBe(false)
    expect((await webInvoke<{ id: string }[]>('list_trash')).map((one) => one.id)).toEqual([entry.id])
    await restore(entry.id)
    expect(disk.files.get('/Notes/Idea.md')?.content).toBe('idea')
  })
  test('of a space the account gives back goes to Recently deleted with it, to come back whole', async () => {
    away({ yes: false }, ['/Notes/Plan.md'])
    await write('/Notes/Idea.md', 'idea')
    const entry = await trash('/Notes', 'space')
    await restore(entry.id)
    expect(disk.files.get('/Notes/Plan.md')?.content).toBe('Ship Monday')
    expect(disk.files.get('/Notes/Idea.md')?.content).toBe('idea')
  })
  test('of a space with nothing on this device lets the space go with nothing put in Recently deleted', async () => {
    away({ yes: true }, ['/Notes/Plan.md'])
    await trash('/Notes', 'space')
    expect(await webInvoke('path_exists', { path: '/Notes' })).toBe(false)
    expect(await webInvoke('list_trash')).toEqual([])
  })
  test('does not keep its space from being renamed, offline or not, and goes with the space, its words left with the account', async () => {
    const asked = away({ yes: true }, ['/Notes/Plan.md', '/Other/x.md'])
    await write('/Notes/Idea.md', 'idea')
    expect(await webInvoke('rename_space', { from: '/Notes', name: 'Ideas' })).toEqual({
      name: 'Ideas',
      path: '/Ideas',
    })
    expect(disk.files.get('/Ideas/Idea.md')?.content).toBe('idea')
    expect(disk.files.has('/Notes/Idea.md')).toBe(false)
    expect(keptAway.at('/Ideas/Plan.md')).not.toBeNull()
    expect(keptAway.under('/Notes')).toEqual([])
    expect(keptAway.at('/Other/x.md')).not.toBeNull()
    expect((await webInvoke<{ path: string }[]>('list_spaces')).map((one) => one.path)).toEqual(['/Ideas', '/Other'])
    expect(asked).toEqual([])
  })
  test('of a space with nothing else on this device lets the space be renamed all the same', async () => {
    away({ yes: true }, ['/Notes/Plan.md'])
    expect(await webInvoke('rename_space', { from: '/Notes', name: 'Ideas' })).toEqual({
      name: 'Ideas',
      path: '/Ideas',
    })
    expect((await webInvoke<{ path: string }[]>('list_spaces')).map((one) => one.path)).toEqual(['/Ideas'])
  })
  test('stays where it was when the space would be renamed onto another', async () => {
    away({ yes: true }, ['/Notes/Plan.md'])
    await write('/Ideas/x.md', 'x')
    await expect(webInvoke('rename_space', { from: '/Notes', name: 'Ideas' })).rejects.toThrow(
      'something already lives there',
    )
    expect(keptAway.at('/Notes/Plan.md')).not.toBeNull()
  })
  test('of a deleted space goes with it, so the space is not listed again', async () => {
    away({ yes: true }, ['/Notes/Plan.md'])
    await write('/Notes/Idea.md', 'idea')
    await webInvoke('delete_space', { path: '/Notes' })
    expect(await webInvoke('list_spaces')).toEqual([])
  })
  test('is in the link index as the account read it, and by its name before that', async () => {
    await write('/Notes/Idea.md', 'see [[Plan]]')
    keptAway.keep(
      [
        { id: 'n1', path: '/Notes/Work/Plan.md', size: 12, modified: 5 },
        { id: 'n2', path: '/Notes/Later.md', size: 3, modified: 5 },
      ],
      () => Promise.resolve(false),
    )
    const stamp = { size: 12, mtime: 5, ctime: 5 }
    const said = indexed('Plan.md', '# Plan\n\n- [ ] ship #work\n', stamp)
    if (said) keptAway.answeredBy(new Map([['n1', said]]), () => Promise.resolve(true))
    const found = await scan()
    const plan = found.notes.find((one) => one.path === 'Work/Plan.md')
    expect(plan).toMatchObject({ name: 'Plan', headings: ['Plan'], tags: ['work'] })
    expect(plan?.tasks?.map((one) => one.text)).toEqual(['ship #work'])
    expect(found.notes.find((one) => one.path === 'Later.md')).toMatchObject({
      name: 'Later',
      links: [],
      bare: false,
    })
    expect(found.notes.map((one) => one.path).sort()).toEqual(['Idea.md', 'Later.md', 'Work/Plan.md'])
    expect(await webInvoke('space_tags', { root: '/Notes' })).toEqual([{ tag: '#work', count: 1 }])
  })
  test('counts the tags of its own space, reading none of the notes of another', async () => {
    away()
    const stamp = { size: 12, mtime: 5, ctime: 5 }
    const said = indexed('Plan.md', '# Plan\n\nkept away #work\n', stamp)
    if (said) keptAway.answeredBy(new Map([['n1', said]]), () => Promise.resolve(true))
    await write('/Notes/a.md', 'one #work')
    await write('/Notes/Deep/b.md', 'two #work #home')
    await write('/Other/c.md', 'three #home')
    const { files } = await import('./store')
    const read = vi.spyOn(files, 'between')
    expect(await webInvoke('space_tags', { root: '/Notes' })).toEqual([
      { tag: '#work', count: 3 },
      { tag: '#home', count: 1 },
    ])
    const rows = await Promise.all(read.mock.results.map((one) => one.value as Promise<FileRow[]>))
    expect(rows.flat().map((row) => row.path)).not.toContain('/Other/c.md')
    read.mockRestore()
  })
  test('let go of, its row goes with nothing kept', async () => {
    await write('/Notes/Plan.md', 'Ship Monday')
    await webInvoke('let_go_note', { path: '/Notes/Plan.md' })
    expect(disk.files.has('/Notes/Plan.md')).toBe(false)
    expect(disk.snapshots).toEqual([])
  })
})
describe('the scratchpad', () => {
  test('lives under the new name and starts empty', async () => {
    const path = await webInvoke<string>('scratchpad_path')
    expect(path).toBe('/.orden/Scratchpad.md')
    expect(await read(path)).toBe('')
  })
  test('brings the words written under the old name, which then lives only under the new one', async () => {
    await write('/.nib/Scratchpad.md', 'kept words')
    const path = await webInvoke<string>('scratchpad_path')
    expect(path).toBe('/.orden/Scratchpad.md')
    expect(await read(path)).toBe('kept words')
    expect(disk.files.has('/.nib/Scratchpad.md')).toBe(false)
  })
  test('never writes over a scratchpad already kept under the new name', async () => {
    await write('/.orden/Scratchpad.md', 'newer words')
    await write('/.nib/Scratchpad.md', 'older words')
    expect(await read(await webInvoke<string>('scratchpad_path'))).toBe('newer words')
    expect(await read('/.nib/Scratchpad.md')).toBe('older words')
  })
})
