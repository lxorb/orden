import '../../../sync-ports'
import 'fake-indexeddb/auto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { SpaceLinks } from '@orden/scan/note'
import { indexed } from '@orden/scan/indexed'
import { memoryStorage } from '../../../../../test/disk'
import { keptAway, NOT_HERE } from '../../../away/src/api'
import { forgetSeedStore, rememberSeedIn, seedSpaceRoot } from '../../../seeded/src/api'
import { openerFor } from '../../../workspace/src/openers'
import { MOST_NOTE_BYTES, seed, TOO_LARGE, webInvoke } from './commands'
import { SCANNED_AT_ONCE } from './listing'
import { rowsAt } from './store'

const desk = vi.hoisted(() => ({ yes: false }))
vi.mock('../../../platform/src/api', async (load) => ({
  ...(await load<object>()),
  get isDesktop() {
    return desk.yes
  },
}))
interface Listed {
  name: string
  path: string
  is_dir: boolean
  evicted?: boolean
  children: Listed[]
}
vi.stubGlobal('localStorage', memoryStorage())
const { words } = rowsAt('/')
const write = (path: string, content = '', more = {}) => webInvoke('write_note', { path, content, ...more })
const read = (path: string) => webInvoke<string>('read_note', { path })
const rename = (from: string, to: string, more = {}) => webInvoke('rename_note', { from, to, ...more })
const copy = (from: string, to: string) => webInvoke('copy_path', { from, to })
const trash = (path: string, kind = 'note', more = {}) =>
  webInvoke<{ id: string }>('trash_item', { path, kind, ...more })
const restore = (id: string) => webInvoke<string>('restore_trash', { id })
const binned = async () => (await webInvoke<{ from: string }[]>('list_trash')).map((one) => one.from).sort()
const highlight = (path: string, content: string) => webInvoke('write_highlights', { path, content })
const highlights = (path: string) => webInvoke<string>('read_highlights', { path })
const put = (path: string, text: string) =>
  webInvoke('write_bytes', { path, bytes: Uint8Array.from(text, (letter) => letter.charCodeAt(0)) })
const got = (path: string) =>
  webInvoke<ArrayBuffer>('read_file', { path }).then(
    (bytes) => String.fromCharCode(...new Uint8Array(bytes)),
    () => null,
  )
const treeOf = (more = {}) => webInvoke<Listed>('read_tree', { root: '/Notes', ...more })
async function held(root = '/'): Promise<Record<string, string | null>> {
  const options = { every: true, papers: true, showHidden: true }
  const flat = (one: Listed): Listed[] => [one, ...one.children.flatMap(flat)]
  const all = flat(await webInvoke<Listed>('read_tree', { root, options })).filter((one) => !one.is_dir)
  const out: Record<string, string | null> = {}
  for (const { path } of all) out[path.replace(/^\/\.trash\/[^/]+/, '/.trash')] = await got(path)
  return out
}
const scan = () => webInvoke<SpaceLinks>('scan_links', { root: '/Notes' })
async function older(store: string, change: (rows: IDBObjectStore) => void) {
  await words.paths()
  await new Promise<void>((done, failed) => {
    const opening = indexedDB.open('orden')
    opening.onsuccess = () => {
      const transaction = opening.result.transaction(store, 'readwrite')
      change(transaction.objectStore(store))
      transaction.oncomplete = () => {
        opening.result.close()
        done()
      }
      transaction.onabort = () => failed(transaction.error ?? new Error('rolled back'))
    }
  })
}
beforeEach(async () => {
  await new Promise((done) => (indexedDB.deleteDatabase('orden').onsuccess = done))
  localStorage.clear()
  forgetSeedStore()
  keptAway.clear()
})
afterEach(() => {
  vi.restoreAllMocks()
})
describe('every act on the files is one step', () => {
  const MED = {
    '/Notes/Med/a.md': 'a',
    '/Notes/Med/deep/b.md': 'b',
    '/Notes/Med/cat.png': 'cat',
    '/Notes/Med/p.pdf': 'pdf',
    '/Notes/Med/p.pdf.highlights.json': '[1]',
    '/Notes/Talk.pages': '{}',
    '/Notes/Talk.pages.pdf': 'paper',
    '/Notes/Talk.pages.pdf.highlights.json': '[2]',
    '/Notes/odd.md': '\u00ff\u00fe',
  }
  const acts: Record<string, () => Promise<unknown>> = {
    'a folder renamed': () => rename('/Notes/Med', '/Notes/Done'),
    'a notebook renamed with its paper': () => rename('/Notes/Talk.pages', '/Notes/Told.pages'),
    'a PDF renamed with its highlights': () => rename('/Notes/Med/p.pdf', '/Notes/q.pdf'),
    'a folder copied': () => copy('/Notes/Med', '/Notes/Again'),
    'a folder deleted': () => trash('/Notes/Med', 'folder'),
    'a notebook deleted': () => trash('/Notes/Talk.pages'),
    'a folder removed': () => webInvoke('delete_folder', { path: '/Notes/Med' }),
    'a space renamed': () => webInvoke('rename_space', { from: '/Notes', name: 'Ideas' }),
    'words over bytes': () => webInvoke('write_bytes', { path: '/Notes/odd.md', base64: btoa('words') }),
    'a file put back': async () => restore((await webInvoke<{ id: string }[]>('list_trash'))[0]?.id ?? ''),
    'words set aside': () => webInvoke('trash_words', { path: '/Notes/Med/a.md', content: 'mine' }),
  }
  const FULL = new DOMException('the disk is full', 'QuotaExceededError')
  test.each(Object.keys(acts))('%s: whichever write fails, nothing is lost and nothing is half done', async (name) => {
    for (const [path, text] of Object.entries(MED)) await put(path, text)
    await write('/Notes/Gone.md', 'gone')
    await trash('/Notes/Gone.md')
    const before = [await held(), await binned()]
    const real = Object.getOwnPropertyDescriptor(IDBObjectStore.prototype, 'put')?.value as IDBObjectStore['put']
    for (let failing = 1; ; failing++) {
      let left = failing
      const puts = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (
        this: IDBObjectStore,
        ...row
      ) {
        if (--left === 0) throw FULL
        return real.apply(this, row)
      })
      const landed = await acts[name]?.().then(
        () => true,
        (error: unknown) => error !== FULL,
      )
      puts.mockRestore()
      if (landed) break
      expect([await held(), await binned()]).toEqual(before)
    }
    expect([await held(), await binned()]).not.toEqual(before)
  })
  test('two at once both land', async () => {
    await write('/Notes/One.md', 'one')
    await write('/Notes/Two.md', 'two')
    const [one, two] = await Promise.all([trash('/Notes/One.md'), trash('/Notes/Two.md')])
    expect(await binned()).toEqual(['/Notes/One.md', '/Notes/Two.md'])
    await Promise.all([restore(one.id), restore(two.id)])
    expect(await held()).toEqual({ '/Notes/One.md': 'one', '/Notes/Two.md': 'two' })
  })
})
describe('a note', () => {
  test('is refused past the ceiling the desktop refuses at, in the same words, and set aside when written over', async () => {
    const crate = fileURLToPath(new URL('../../../../../src-tauri/crates/notes/src/notes.rs', import.meta.url))
    expect(readFileSync(crate, 'utf8')).toContain('pub const MOST_NOTE_BYTES: u64 = 64 * 1024 * 1024;')
    expect(readFileSync(crate, 'utf8')).toContain(`pub const TOO_LARGE: &str = "${TOO_LARGE}";`)
    await write('/Notes/Dump.md', '€'.repeat(Math.floor(MOST_NOTE_BYTES / 3) + 1))
    await expect(read('/Notes/Dump.md')).rejects.toThrow(TOO_LARGE)
    await write('/Notes/Dump.md', 'short')
    expect(await read('/Notes/Dump.md')).toBe('short')
    expect(await binned()).toEqual(['/Notes/Dump.md'])
  })
  test('whose bytes are not words is there but unread, and is set aside before words land on it (#2240, #2263)', async () => {
    await write('/Notes/odd.md', 'old words')
    await put('/Notes/odd.md', '\u00ff\u00fe')
    await rename('/Notes/odd.md', '/Notes/N.md')
    await expect(read('/Notes/N.md')).rejects.toThrow()
    expect(await webInvoke('look_note', { path: '/Notes/N.md' })).toEqual({ kind: 'unread', token: expect.any(String) })
    expect((await scan()).notes).toEqual([])
    await write('/Notes/N.md', 'words now')
    expect(await held()).toEqual({ '/Notes/N.md': 'words now', '/.trash/N.md': '\u00ff\u00fe' })
  })
  test('an earlier build left among the pictures is read as words, and beside an older note is not dropped for it', async () => {
    const row = (path: string, data: string) => ({ path, type: '', data, modified: 1 })
    await older('assets', (rows) => {
      rows.put(row('/Notes/p.pdf.highlights.json', btoa('{"kept":true}')))
      rows.put(row('/Notes/L.md', '//4='))
    })
    await older('files', (rows) => rows.put({ path: '/Notes/L.md', content: 'older', created: 1, modified: 5 }))
    expect(await highlights('/Notes/p.pdf')).toBe('{"kept":true}')
    await highlight('/Notes/p.pdf', '{}')
    expect(await highlights('/Notes/p.pdf')).toBe('{}')
    expect(await got('/Notes/L.md')).toBe('\u00ff\u00fe')
  })
  test('keeps a name no disk could hold when another device gave it', async () => {
    await write('/Notes/nul.md', '# Plan', { arrived: true })
    await rename('/Notes/nul.md', '/Notes/con.md', { arrived: true })
    await copy('/Notes/con.md', '/Notes/What? a<b>c.md')
    expect(await held()).toEqual({ '/Notes/con.md': '# Plan', '/Notes/What? a<b>c.md': '# Plan' })
  })
  test('keeps the moment it was made across a rewrite, and takes the times it is handed', async () => {
    const stamp = (path: string) => webInvoke<{ modified: number; created: number }>('file_stamp', { path })
    await write('/Notes/Old.md', 'one')
    await put('/Notes/old.png', 'x')
    const times = { modified: 1_600_000_000_000, created: 1_500_000_000_000 }
    for (const path of ['/Notes/Old.md', '/Notes/old.png']) await webInvoke('set_file_times', { path, ...times })
    expect(await stamp('/Notes/Old.md')).toEqual({ ...times, len: 3 })
    expect((await stamp('/Notes/old.png')).modified).toBe(times.modified)
    await write('/Notes/Old.md', 'two')
    expect((await stamp('/Notes/Old.md')).created).toBe(times.created)
    await expect(webInvoke('set_file_times', { path: '/Notes/Gone.md', modified: 1 })).rejects.toThrow()
  })
  test('is counted in bytes by its stamp, so sync knows one too large to send (#2376)', async () => {
    await put('/Notes/a.png', 'abcd')
    await write('/Notes/Idea.md', 'für')
    for (const path of ['/Notes/a.png', '/Notes/Idea.md']) {
      expect(await webInvoke('file_stamp', { path })).toMatchObject({ len: 4 })
    }
    expect(await webInvoke('file_stamp', { path: '/Notes' })).toBeNull()
  })
  test('keeps forty versions, none twice in a row and none blank, read back by the id the listing gave', async () => {
    const path = '/Notes/Idea.md'
    for (let one = 0; one < 45; one++) await webInvoke('snapshot_note', { path, content: `v${String(one)}` })
    for (const content of ['v44', ' \n']) await webInvoke('snapshot_note', { path, content })
    const listed = await webInvoke<{ path: string }[]>('list_snapshots', { path })
    const words = await Promise.all(listed.map((one) => webInvoke<string>('read_snapshot', { path: one.path })))
    expect(words.sort()).toEqual(Array.from({ length: 40 }, (_, at) => `v${String(at + 5)}`).sort())
  })
  test('takes its versions along to a new name, in a folder too, and one that is gone is refused (lxorb/orden-issues#2612)', async () => {
    const versions = async (path: string) => {
      const listed = await webInvoke<{ path: string }[]>('list_snapshots', { path })
      return Promise.all(listed.map((one) => webInvoke<string>('read_snapshot', { path: one.path })))
    }
    for (const path of ['/Notes/Trip/a.md', '/Notes/Trip 2/b.md', '/Notes/Later/a.md'])
      await webInvoke('snapshot_note', { path, content: path })
    await webInvoke('rehome_snapshots', { from: '/Notes/Trip', to: '/Notes/Later' })
    await webInvoke('rehome_snapshots', { from: '/Notes/Later/a.md', to: '/Notes/Plan.md' })
    expect((await versions('/Notes/Plan.md')).sort()).toEqual(['/Notes/Later/a.md', '/Notes/Trip/a.md'])
    expect(await versions('/Notes/Trip 2/b.md')).toEqual(['/Notes/Trip 2/b.md'])
    for (const path of ['99', 'x']) await expect(webInvoke('read_snapshot', { path })).rejects.toThrow()
  })
})
test('a file is kept as what its name says, so text renamed to a note is found, and renamed back is the same bytes', async () => {
  await put('/Notes/log.txt', '# Log')
  await rename('/Notes/log.txt', '/Notes/log.md')
  expect((await scan()).notes.map((one) => one.path)).toEqual(['log.md'])
  await rename('/Notes/log.md', '/Notes/log.txt')
  expect(await held()).toEqual({ '/Notes/log.txt': '# Log' })
})
test('a change that landed answers so, though no other tab could be told', async () => {
  vi.spyOn(BroadcastChannel.prototype, 'postMessage').mockImplementation(() => {
    throw new Error('the channel is closed')
  })
  expect(await write('/Notes/Idea.md', 'kept')).toBeNull()
  expect(await read('/Notes/Idea.md')).toBe('kept')
})
describe('what goes with a file', () => {
  const paper = '/Notes/Talk.pages.pdf'
  const marks = `${paper}.highlights.json`
  beforeEach(async () => {
    await write('/Notes/Talk.pages', '{}')
    await put(paper, 'paper')
    await highlight(paper, '[1]')
  })
  test('is listed once its notebook has gone, and a PDF beside a notebook becomes its paper when sync says so', async () => {
    const names = async (options = {}) => (await treeOf({ options })).children.map((one) => one.name)
    expect(await names()).toEqual(['Talk.pages'])
    expect(await names({ papers: true })).toEqual(['Talk.pages', 'Talk.pages.pdf'])
    await webInvoke('let_go_note', { path: '/Notes/Talk.pages' })
    expect(await names()).toEqual(['Talk.pages.pdf'])
    await write('/Notes/New.pages', '{}')
    await rename(paper, '/Notes/New.pages.pdf', { hold: true })
    expect(await got('/Notes/New.pages.pdf')).toBe('paper')
  })
  test('belongs to a PDF and to nothing else, and goes with its last mark', async () => {
    await expect(highlights('/Notes/Idea.md')).rejects.toThrow()
    await expect(highlight('/Notes/Idea.md', '{}')).rejects.toThrow()
    await highlight(paper, '')
    expect(await held()).not.toHaveProperty(marks)
    await put(marks, '\u00ff\u00fe')
    await expect(highlights(paper)).rejects.toThrow('not words')
  })
})
describe('spaces', () => {
  const names = async () => (await webInvoke<{ path: string }[]>('list_spaces')).map((one) => one.path)
  test('are the folders under the root, in order, and step their name rather than join one there', async () => {
    await write('/Work/a.md')
    await write('/Notes/b.md')
    await trash('/Work/a.md')
    await webInvoke('create_folder', { path: '/Work' })
    await put('/Shots/a.png', 'a')
    expect(await names()).toEqual(['/Notes', '/Shots', '/Work'])
    expect(await webInvoke('create_space', { name: 'Notes' })).toEqual({ name: 'Notes 2', path: '/Notes 2' })
  })
  test('renamed, take along where their deleted notes go back to, unless the space was deleted since', async () => {
    await write('/Notes/Old.md', 'old')
    const old = await trash('/Notes/Old.md')
    await webInvoke('create_folder', { path: '/Notes' })
    await trash('/Notes', 'space')
    await new Promise((done) => setTimeout(done, 2))
    await write('/Notes/New.md', 'new')
    const now = await trash('/Notes/New.md')
    await webInvoke('create_folder', { path: '/Notes' })
    await webInvoke('rename_space', { from: '/Notes', name: 'Ideas' })
    await expect(webInvoke('rename_space', { from: '/Notes', name: 'Plans' })).rejects.toThrow('not a space')
    expect([await restore(old.id), await restore(now.id)]).toEqual(['/Notes/Old.md', '/Ideas/New.md'])
  })
  test.each<[string, () => Promise<unknown>]>([
    ['trashed', () => trash('/Notes/In/Read me.md')],
    ['deleted', () => webInvoke('delete_note', { path: '/Notes/In/Read me.md' })],
    ['let go', () => webInvoke('let_go_note', { path: '/Notes/In/Read me.md' })],
    ['moved to another space', () => rename('/Notes/In/Read me.md', '/Work/Read me.md')],
    ['deleted with its folder', () => webInvoke('delete_folder', { path: '/Notes/In' })],
  ])(
    'stay when their last note is %s, the first one of a browser too, until they are deleted themselves (lxorb/orden-issues#2552)',
    async (_how, going) => {
      await put('/Notes/In/Read me.md', 'welcome')
      const id = await webInvoke('root_identity', { path: '/Notes' })
      await going()
      expect(await names()).toContain('/Notes')
      expect(id).toBeTypeOf('string')
      expect(await webInvoke('root_identity', { path: '/Notes' })).toBe(id)
      await webInvoke('delete_space', { path: '/Notes' })
      expect(await names()).not.toContain('/Notes')
      expect(await webInvoke('root_identity', { path: '/Notes' })).toBeNull()
    },
  )
  test('are refused, and so is a place in none, by every command for a note or a folder (lxorb/orden-issues#2552)', async () => {
    await write('/Notes/Notes.md', 'home')
    await write('/Notes/Work/Plan.md', 'ship it')
    const before = await held()
    for (const refused of [
      () => rename('/Notes', '/Overview'),
      () => rename('/Notes/Work', '/Work'),
      () => copy('/Notes/Work', '/Work'),
      () => webInvoke('delete_folder', { path: '/Notes' }),
      () => webInvoke('remove_empty_folder', { path: '/Notes' }),
      () => trash('/Notes', 'folder'),
    ])
      await expect(refused()).rejects.toThrow('is not in a space')
    expect(await held()).toEqual(before)
  })
})
describe('the trash', () => {
  test('gives nothing back that was deleted for good', async () => {
    await write('/Notes/Idea.md', 'first')
    const { id } = await trash('/Notes/Idea.md')
    await webInvoke('purge_trash', { ids: [id] })
    await expect(restore(id)).rejects.toThrow()
    expect([await binned(), await held()]).toEqual([[], {}])
  })
  test('refuses the root and itself, and writes nothing where bytes cannot be set aside', async () => {
    for (const path of ['/', '/.trash']) await expect(trash(path, 'space')).rejects.toThrow()
    await put('/.trash/1/odd.png', 'bytes')
    await expect(write('/.trash/1/odd.png', 'words')).rejects.toThrow()
    expect(await got('/.trash/1/odd.png')).toBe('bytes')
  })
  test('reads of its list what can be read, and still takes a note', async () => {
    const good = { id: '1', kind: 'note', name: 'a.md', from: '/Notes/a.md', trashedAt: 1 }
    for (const [kept, left] of [
      ['not json', []],
      ['{"id":"1"}', []],
      [JSON.stringify([good, null, { ...good, trashedAt: '3' }]), ['/Notes/a.md']],
    ] as const) {
      await older('meta', (rows) => rows.put(kept, 'trash'))
      expect(await binned()).toEqual(left)
    }
    await write('/Notes/Idea.md')
    await trash('/Notes/Idea.md')
    expect(await binned()).toEqual(['/Notes/Idea.md', '/Notes/a.md'])
  })
})
describe('the tree', () => {
  test('holds folders first, then every kind a tab can hold, sorted, and hidden or other files only when asked', async () => {
    const kinds = {
      note: 'a.md',
      web: 'Docs.url',
      pages: 'Journal.pages',
      canvas: 'Board.canvas',
      view: 'Bugs.base',
      chat: 'Team.chat',
      term: 'Build.term',
    }
    for (const [kind, name] of Object.entries(kinds)) {
      expect(openerFor(name, () => false)).toBe(kind)
      await write(`/Notes/${name}`, '{}')
    }
    await webInvoke('create_folder', { path: '/Notes/Work' })
    for (const name of ['.private.md', 'Site.html', '.git/a.md']) await write(`/Notes/${name}`)
    await webInvoke('create_folder', { path: '/Notes/.git/refs' })
    await put('/Notes/paper.pdf', 'pdf')
    await put('/Notes/shot.png', 'png')
    const names = async (options = {}) => (await treeOf({ options })).children.map((one) => one.name)
    const shown = [
      'Work',
      'a.md',
      'Board.canvas',
      'Bugs.base',
      'Build.term',
      'Docs.url',
      'Journal.pages',
      'paper.pdf',
      'Team.chat',
    ]
    expect(await names()).toEqual(shown)
    expect(await names({ showHidden: true })).toEqual(['.git', 'Work', '.private.md', ...shown.slice(1)])
    expect(await names({ every: true })).toContain('shot.png')
    desk.yes = true
    expect(await names()).toContain('Site.html')
    desk.yes = false
    for (const root of ['/Notes/Gone', '/Notes/a.md', '/Gone'])
      await expect(treeOf({ root })).rejects.toThrow('not a folder')
  })
})
describe('a pasted picture', () => {
  const save = (name: string, more = {}) =>
    webInvoke<string>('save_asset', { notePath: '/Notes/Work/Plan.md', folder: '', name, bytes: [1], ...more })
  test('goes in the folder asked for, inside the space, and is named relative to the note', async () => {
    expect(await save('a/b.png', { folder: undefined })).toBe('assets/a-b.png')
    expect(await save('pic.png', { folder: '../assets' })).toBe('../assets/pic.png')
    expect(await save('CON.png')).toBe('_CON.png')
    for (const folder of ['../../elsewhere', '../../Other/assets'])
      await expect(save('x.png', { folder })).rejects.toThrow()
    expect(
      Object.keys(await held())
        .filter((path) => !path.endsWith('.keep'))
        .sort(),
    ).toEqual(['/Notes/Work/_CON.png', '/Notes/Work/assets/a-b.png', '/Notes/assets/pic.png'])
  })
  test('steps past another of its name, a notebook’s paper and leftover highlights, and is the one copy when dropped twice', async () => {
    await write('/Notes/Work/Report.pages', '{}')
    await highlight('/Notes/Work/X.pdf', '[]')
    expect(await save('X.pdf')).toBe('X 2.pdf')
    expect(await save('Report.pages.pdf')).toBe('Report.pages 2.pdf')
    expect(await save('Report.pages.pdf')).toBe('Report.pages 2.pdf')
    expect(await save('scan.pdf')).toBe('scan.pdf')
    expect(await save('scan.pdf', { bytes: [2] })).toBe('scan 2.pdf')
    expect(await save('scan.pdf', { bytes: [2] })).toBe('scan 2.pdf')
    expect(await save('scan.pdf', { fresh: true })).toBe('scan 3.pdf')
  })
})
test('an installed theme is listed, read back, replaced and taken away, and its id is never another key', async () => {
  expect(await webInvoke('list_themes')).toEqual([])
  await webInvoke('write_theme', { id: 'warm-paper', css: 'one' })
  const path = await webInvoke<string>('write_theme', { id: 'warm-paper', css: 'two' })
  expect(await webInvoke('list_themes')).toEqual([{ id: 'file:warm-paper', name: 'Warm paper', path }])
  expect(await webInvoke('read_theme', { path })).toBe('two')
  for (const id of ['../custom', 'Mono', 'a b', ''])
    await expect(webInvoke('write_theme', { id, css: 'x' })).rejects.toThrow()
  await webInvoke('remove_theme', { id: 'warm-paper' })
  for (const gone of [path, 'identity']) await expect(webInvoke('read_theme', { path: gone })).rejects.toThrow()
})
test('a command the browser lacks hides its feature, and one nobody stood in for says so', async () => {
  expect(await webInvoke('has_pandoc')).toBe(false)
  await expect(webInvoke('open_the_pod_bay_doors')).rejects.toThrow()
})
describe('the welcome note', () => {
  test('is written on a first visit alone, into the default space', async () => {
    await seed()
    const [path] = Object.keys(await held())
    expect(path).toMatch(new RegExp(`^${seedSpaceRoot()}/`))
    await webInvoke('delete_note', { path })
    await seed()
    expect(await held()).toEqual({})
  })
  test('is not written to a device that already had notes, nor once that is empty, nor where a lasting store knows it was', async () => {
    await write('/Notes/Mine.md', 'mine')
    await seed()
    await webInvoke('delete_note', { path: '/Notes/Mine.md' })
    await seed()
    expect(seedSpaceRoot()).toBeNull()
    localStorage.clear()
    rememberSeedIn({ read: () => Promise.resolve(true), write: () => Promise.resolve() })
    await seed()
    expect(await held()).toEqual({})
  })
})
describe('reading a whole space for the link index', () => {
  const page = 'the wind was steady and the ink took its time. '.repeat(90)
  const numbered = (at: number) => `/Notes/note-${String(at).padStart(3, '0')}.md`
  const drawn = JSON.stringify({
    nodes: [{ id: 'a', type: 'file', x: 0, y: 0, width: 1, height: 1, file: 'note-001.md' }],
    edges: [],
    orden: { version: 1, icon: 'rocket', ink: [], padding: 'x'.repeat(400_000) },
  })
  const chunks = async (work: () => Promise<unknown>) => {
    const between = vi.spyOn(words, 'between')
    await work()
    const rows = await Promise.all(between.mock.results.map((one) => one.value as ReturnType<typeof words.between>))
    between.mockRestore()
    return rows
  }
  test('answers every note in order, in chunks of about one length, and a plane by its marks without reading it', async () => {
    for (let at = 0; at < 150; at++) await write(numbered(at), `see [[note-000]]\n${page}`)
    await write('/Notes/note-050.canvas', drawn)
    await write('/Notes/note-060.pages', drawn)
    let found = await scan()
    const read = await chunks(async () => (found = await scan()))
    for (const rows of read) {
      expect(rows.reduce((sum, row) => sum + row.content.length, 0)).toBeLessThanOrEqual(SCANNED_AT_ONCE)
    }
    expect(read.flat().map((row) => row.path)).toEqual(Array.from({ length: 150 }, (_, at) => numbered(at)))
    const plane = found.notes.find((one) => one.path === 'note-050.canvas')
    expect([plane?.icon, plane?.links.map((link) => link.target)]).toEqual(['rocket', ['/note-001.md']])
    expect(found.files).toEqual(['note-050.canvas', 'note-060.pages'])
    expect(found.notes).toHaveLength(152)
    expect(found.notes[5]?.links).toHaveLength(1)
  })
  test('learns what an older listing did not know, and reads by it from then on', async () => {
    for (let at = 0; at < 200; at++) await write(numbered(at), page)
    await write('/Notes/Board.canvas', drawn)
    await older('stats', (rows) => {
      for (let at = 0; at < 200; at++) rows.put({ path: numbered(at), modified: 1, created: 1 })
      rows.put({ path: '/Notes/Board.canvas', modified: 1, created: 1 })
    })
    await older('files', (rows) => {
      for (let at = 0; at < 200; at++) rows.put({ path: numbered(at), content: page, modified: 1, created: 1 })
      rows.put({ path: '/Notes/Board.canvas', content: drawn, modified: 1, created: 1 })
    })
    const first = await chunks(scan)
    expect(first.map((rows) => rows.length)).toEqual([1, 128, 72])
    const second = await chunks(scan)
    expect(second.flat()).toHaveLength(200)
    expect(Math.max(...second.map((rows) => rows.length))).toBeLessThan(128)
  })
  test('leaves out the app’s own files, scaffolding and other spaces, and keeps the files beside the notes', async () => {
    for (const path of ['Idea.md', '.Inbox.md', '.orden/Draft.md', '../Other/Idea.md'])
      await write(`/Notes/${path}`, 'x')
    await webInvoke('create_folder', { path: '/Notes/Deep' })
    await put('/Notes/pics/a.png', 'a')
    await highlight('/Notes/p.pdf', '{}')
    const found = await scan()
    expect([found.notes.map((one) => one.path), found.files]).toEqual([['Idea.md'], ['pics/a.png']])
  })
})
describe('a note kept away', () => {
  function away(online: boolean, paths = ['/Notes/Plan.md']) {
    const line = { asked: [] as string[], online }
    keptAway.keep(
      paths.map((path, at) => ({ id: `n${String(at + 1)}`, path, size: 12, modified: 5 })),
      async (path) => {
        line.asked.push(path)
        if (!line.online) return false
        for (const one of paths.filter((each) => each === path || each.startsWith(`${path}/`))) {
          await write(one, 'Ship Monday', { raw: true, arrived: true })
        }
        return true
      },
    )
    return line
  }
  test('is listed with its cloud and counts as there, but not for the engine, which reads the rows as they are', async () => {
    const line = away(true)
    expect((await treeOf()).children.map((one) => [one.path, one.evicted])).toEqual([['/Notes/Plan.md', true]])
    expect(await webInvoke('path_exists', { path: '/Notes/Plan.md' })).toBe(true)
    expect(await webInvoke('list_spaces')).toEqual([{ name: 'Notes', path: '/Notes' }])
    const over = { was: 'none', arrived: true }
    await webInvoke('create_folder', { path: '/Notes' })
    expect(await write('/Notes/Plan.md', 'x', over)).toBe('changed')
    expect((await treeOf({ raw: true })).children).toEqual([])
    expect(await webInvoke('path_exists', { path: '/Notes/Plan.md', raw: true })).toBe(false)
    await expect(webInvoke('read_note', { path: '/Notes/Plan.md', raw: true })).rejects.toThrow()
    expect(await write('/Notes/Plan.md', 'x', { ...over, raw: true })).toBeNull()
    expect(line.asked).toEqual([])
  })
  test('keeps the folder it is in from being written as a file', async () => {
    away(true, ['/Notes/Trip/Plan.md'])
    await webInvoke('create_folder', { path: '/Notes' })
    expect(await write('/Notes/Trip', 'x', { was: 'none', raw: true, arrived: true })).toBe('changed')
    expect((await treeOf({ raw: true })).children).toEqual([])
  })
  test('is no name in the way of the engine’s write or move, which another device’s tree made', async () => {
    const line = away(true)
    const { appWorld } = await import('../../../sync-client/src/app-world')
    const written: string[] = []
    const { disk } = appWorld(() => null, {
      written: (path: string) => void written.push(path),
      moved: () => Promise.resolve(),
      holdingWrites: (_from: string, run: () => Promise<void>) => run(),
    } as unknown as Parameters<typeof appWorld>[1])
    expect(await disk.look('/Notes/Plan.md')).toEqual({ kind: 'gone' })
    await disk.write('/Notes/Plan.md', 'Ship Monday', { kind: 'gone' })
    expect(written).toEqual(['/Notes/Plan.md'])
    await webInvoke('delete_note', { path: '/Notes/Plan.md' })
    await write('/Notes/Other.md', 'other')
    await disk.move('/Notes/Other.md', '/Notes/Plan.md', 'file')
    expect(await held()).toMatchObject({ '/Notes/Plan.md': 'other' })
    expect(line.asked).toEqual([])
  })
  test('is fetched once before it is read, copied, written over, moved to another space or deleted, and offline each is refused', async () => {
    const acts: [string, () => Promise<unknown>][] = [
      ['read', () => read('/Notes/Plan.md')],
      ['copy', () => copy('/Notes', '/Work/Copied')],
      ['write', () => write('/Notes/Plan.md', 'Ship Friday')],
      ['delete', () => trash('/Notes/Plan.md')],
    ]
    await write('/Notes/Idea.md', 'idea')
    for (const [name, act] of [...acts, ['move', () => rename('/Notes/Plan.md', '/Work/Plan.md')] as const]) {
      const line = away(false)
      const before = await held()
      await expect(act(), name).rejects.toThrow(NOT_HERE)
      expect(keptAway.offline).toBe(true)
      expect(await held()).toEqual(before)
      line.online = true
      line.asked.length = 0
      if (name === 'move') await read('/Notes/Plan.md')
      await act()
      expect(line.asked.length, name).toBe(1)
      expect(keptAway.all()).toEqual([])
      if (name === 'delete') await restore((await webInvoke<{ id: string }[]>('list_trash'))[0]?.id ?? '')
      if (name !== 'move') expect(await got('/Notes/Plan.md')).toMatch(/^Ship /)
      await webInvoke('delete_note', { path: '/Notes/Plan.md' })
    }
  })
  test('is renamed with no row to move, and no name is given out over it', async () => {
    const line = away(false)
    await write('/Notes/Other.md', 'other')
    await expect(rename('/Notes/Other.md', '/Notes/Plan.md')).rejects.toThrow('something already lives there')
    await rename('/Notes/Plan.md', '/Notes/Later.md')
    expect(line.asked).toEqual([])
  })
  test('of a space goes with it when it is deleted: into the trash if it can be had, let go if not', async () => {
    for (const online of [true, false]) {
      away(online, ['/Notes/Plan.md', '/Other/x.md'])
      await write('/Notes/Idea.md', 'idea')
      const { id } = await trash('/Notes', 'space')
      expect(keptAway.all().map((one) => one.path)).toEqual(['/Other/x.md'])
      await restore(id)
      expect(Object.keys(await held('/Notes'))).toEqual(
        online ? ['/Notes/Idea.md', '/Notes/Plan.md'] : ['/Notes/Idea.md'],
      )
      await webInvoke('delete_space', { path: '/Notes' })
    }
    away(false)
    await trash('/Notes', 'space')
    expect([await webInvoke('list_spaces'), await binned()]).toEqual([[], []])
  })
  test('goes with its space to a new name, its words left with the account, and stays when that name is taken', async () => {
    const line = away(false, ['/Notes/Plan.md', '/Other/x.md'])
    await write('/Ideas/x.md', 'x')
    await expect(webInvoke('rename_space', { from: '/Notes', name: 'Ideas' })).rejects.toThrow(
      'something already lives there',
    )
    expect(keptAway.at('/Notes/Plan.md')).not.toBeNull()
    expect(await webInvoke('rename_space', { from: '/Notes', name: 'Plans' })).toEqual({
      name: 'Plans',
      path: '/Plans',
    })
    expect(
      keptAway
        .all()
        .map((one) => one.path)
        .sort(),
    ).toEqual(['/Other/x.md', '/Plans/Plan.md'])
    expect(line.asked).toEqual([])
  })
  test('is in the link index as the account read it, and by its name before that', async () => {
    away(false, ['/Notes/Work/Plan.md', '/Notes/Board.canvas'])
    const plan = async () => (await scan()).notes.find((one) => one.path === 'Work/Plan.md')
    expect(await plan()).toMatchObject({ name: 'Plan', links: [], bare: false })
    expect((await scan()).files).toEqual(['Board.canvas'])
    const said = indexed('Plan.md', '# Plan\n\n- [ ] ship #work\n', { size: 12, mtime: 5, ctime: 5 })
    if (said) keptAway.answeredBy(new Map([['n1', said]]), () => Promise.resolve('whole'))
    expect(await plan()).toMatchObject({ name: 'Plan', headings: ['Plan'], tags: ['work'] })
    await write('/Notes/a.md', 'one #work #home')
    await write('/Other/c.md', 'three #home')
    expect(await webInvoke('space_tags', { root: '/Notes' })).toEqual([
      { tag: '#work', count: 2 },
      { tag: '#home', count: 1 },
    ])
  })
})
test('the scratchpad brings the words written under the old name, never over one already here, and else starts empty', async () => {
  const [now, former] = ['/.orden/Scratchpad.md', '/.nib/Scratchpad.md']
  await write(former, 'kept words')
  expect(await webInvoke('scratchpad_path')).toBe(now)
  expect(await held()).toEqual({ [now]: 'kept words' })
  await write(former, 'older words')
  await webInvoke('scratchpad_path')
  expect(await held()).toEqual({ [now]: 'kept words', [former]: 'older words' })
  for (const path of [now, former]) await webInvoke('delete_note', { path })
  await webInvoke('scratchpad_path')
  expect(await held()).toEqual({ [now]: '' })
})
