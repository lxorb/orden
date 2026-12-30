import '../../../sync-ports'
import 'fake-indexeddb/auto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { type Entry, type Read, sentWas, wasOf } from '@orden/contracts'
import type { SpaceLinks } from '@orden/scan/note'
import { indexed } from '@orden/scan/indexed'
import { inShort, overRead, saved } from '../../../../../test/look'
import { keptAway, NOT_HERE } from '../../../away/src/api'
import { seedSpaceRoot } from '../../../seeded/src/api'
import { openerFor } from '../../../workspace/src/openers'
import { carryScratchpad, MOST_NOTE_BYTES, seed, TOO_LARGE, webInvoke as wholly } from './commands'
import { AT_ONCE } from './reads'
import { rowsAt } from './store'

const desk = vi.hoisted(() => ({ yes: false, waits: true }))
vi.mock('../../../platform/src/api', async (load) => {
  const real = await load<typeof import('../../../platform/src/api')>()
  return {
    ...real,
    get isDesktop() {
      return desk.yes
    },
    whenQuiet: ((run, ms, most) => real.whenQuiet(run, desk.waits ? ms : 0, most)) as typeof real.whenQuiet,
  }
})
interface Listed {
  name: string
  path: string
  is_dir: boolean
  evicted?: boolean
  children: Listed[]
}
const { words } = rowsAt('/')
const webInvoke = inShort(wholly)
const write = (path: string, content = '', more = {}) =>
  'was' in more ? webInvoke('write_note', { path, content, ...more }) : saved(webInvoke, path, content, more)
const read = (path: string) => webInvoke<string>('read_note', { path })
const rename = (from: string, to: string, more = {}) => webInvoke('rename_note', { from, to, ...more })
const copy = (from: string, to: string) => webInvoke('copy_path', { from, to })
const trash = (path: string, kind = 'note', more = {}) =>
  webInvoke<{ id: string }>('trash_item', { path, kind, ...more })
async function goneForGood(path: string, kind: string) {
  const options = { papers: true, every: true, showHidden: true }
  const under = (one: Entry): Entry[] => one.children.flatMap((child) => [child, ...under(child)])
  const listed = under(await webInvoke<Entry>('read_tree', { root: path, options }))
  const named = ({ path: at, is_dir }: Entry) => `${at.slice(path.length + 1)}${is_dir ? '/' : ''}`
  expect(
    await trash(path, kind, { held: Object.fromEntries(listed.map((one) => [named(one), one.modified])) }),
  ).toBeNull()
}
const restore = (id: string) => webInvoke<string>('restore_trash', { id })
const binned = async () => (await webInvoke<{ from: string }[]>('list_trash')).map((one) => one.from).sort()
const highlight = (path: string, content: string) =>
  webInvoke('write_note', { path: `${path}.highlights.json`, content, was: 'none' })
const put = (path: string, text: string) =>
  overRead(webInvoke, 'write_bytes', { path, bytes: Uint8Array.from(text, (letter) => letter.charCodeAt(0)) })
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
    'a folder removed': () => goneForGood('/Notes/Med', 'folder'),
    'a space renamed': () => webInvoke('rename_space', { from: '/Notes', name: 'Ideas' }),
    'words over bytes': () => overRead(webInvoke, 'write_bytes', { path: '/Notes/odd.md', base64: btoa('words') }),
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
        (error: unknown) => (error as Error).message !== FULL.message,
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
  test('a half copy goes with all it holds, a file whose name only ends like the mark of a folder too (lxorb/orden-issues#3406)', async () => {
    const half = '/.New.orden.tmp'
    await webInvoke('create_folder', { path: `${half}/empty` })
    await put(`${half}/x.keep`, 'x')
    await webInvoke('delete_folder', { path: half })
    expect(await held()).toEqual({})
  })
  test('two of one name come back at once, each under a name of its own (lxorb/orden-issues#3244)', async () => {
    await write('/Notes/One.md', 'one')
    const one = await trash('/Notes/One.md')
    await write('/Notes/One.md', 'two')
    const two = await trash('/Notes/One.md')
    const back = await Promise.all([restore(one.id), restore(two.id)])
    expect(back).toEqual(['/Notes/One.md', '/Notes/One 2.md'])
    expect([await held(), await binned()]).toEqual([{ '/Notes/One.md': 'one', '/Notes/One 2.md': 'two' }, []])
  })
})
describe('a note', () => {
  test('has the browser asked to keep it with the first one a person writes, and not for one that arrived', async () => {
    const browser = navigator
    const persist = vi.fn(() => Promise.resolve(false))
    vi.stubGlobal('navigator', {
      userAgent: 'Chrome/143.0.0.0 Safari/537.36',
      storage: { persist, persisted: () => Promise.resolve(false) },
    })
    await write('/Notes/Theirs.md', 'x', { arrived: true })
    expect(persist).not.toHaveBeenCalled()
    await write('/Notes/Mine.md', 'x')
    await write('/Notes/Mine.md', 'y')
    expect(persist).toHaveBeenCalledOnce()
    vi.stubGlobal('navigator', browser)
  })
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
    const unread = { kind: 'unread', token: expect.any(String) }
    expect(await webInvoke('look_note', { path: '/Notes/N.md' })).toEqual(unread)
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
    expect(await webInvoke('read_note', { path: '/Notes/p.pdf.highlights.json' })).toBe('{"kept":true}')
    expect(await got('/Notes/L.md')).toBe('\u00ff\u00fe')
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
  test('keeps the last forty versions in the order they were kept, though the clock goes back', async () => {
    const path = '/Notes/Idea.md'
    let moment = 1_700_000_000_000
    vi.spyOn(Date, 'now').mockImplementation(() => (moment -= 1000))
    for (let one = 0; one < 45; one++) await webInvoke('snapshot_note', { path, content: `v${String(one)}` })
    const listed = await webInvoke<{ path: string }[]>('list_snapshots', { path })
    const words = await Promise.all(listed.map((one) => webInvoke<string>('read_snapshot', { path: one.path })))
    expect(words).toEqual(Array.from({ length: 40 }, (_, at) => `v${String(44 - at)}`))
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
test('a note is let go only as it was read (lxorb/orden-issues#3068)', async () => {
  const path = '/Notes/Later.md'
  await webInvoke('create_folder', { path: '/Notes' })
  await write(path, 'words')
  const was = sentWas(wasOf(await webInvoke<Read>('look_note', { path, raw: true })))
  await write(path, 'new words')
  expect(await webInvoke('let_go_note', { path, was })).toBe(false)
  expect(await read(path)).toBe('new words')
  await expect(webInvoke('let_go_note', { path })).rejects.toThrow('came without what was read there')
  expect(await overRead(webInvoke, 'let_go_note', { path })).toBe(true)
  expect(await webInvoke('look_note', { path, raw: true })).toEqual({ kind: 'gone' })
})
describe('what goes with a file', () => {
  const paper = '/Notes/Talk.pages.pdf'
  beforeEach(async () => {
    await write('/Notes/Talk.pages', '{}')
    await put(paper, 'paper')
    await highlight(paper, '[1]')
  })
  test('is listed once its notebook has gone, and a PDF beside a notebook becomes its paper when sync says so', async () => {
    const names = async (options = {}) => (await treeOf({ options })).children.map((one) => one.name)
    expect(await names()).toEqual(['Talk.pages'])
    expect(await names({ papers: true })).toEqual(['Talk.pages', 'Talk.pages.pdf'])
    await overRead(webInvoke, 'let_go_note', { path: '/Notes/Talk.pages' })
    expect(await names()).toEqual(['Talk.pages.pdf'])
    await write('/Notes/New.pages', '{}')
    await rename(paper, '/Notes/New.pages.pdf', { hold: true })
    expect(await got('/Notes/New.pages.pdf')).toBe('paper')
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
  test('are never two of one name, however its accents are spelled', async () => {
    await webInvoke('create_folder', { path: '/Caf\u00e9' })
    await webInvoke('create_folder', { path: '/Work' })
    expect(await webInvoke('create_space', { name: 'Cafe\u0301' })).toMatchObject({ name: 'Cafe\u0301 2' })
    await expect(webInvoke('rename_space', { from: '/Work', name: 'Cafe\u0301' })).rejects.toThrow()
    expect(await webInvoke('rename_space', { from: '/Caf\u00e9', name: 'Cafe\u0301' })).toMatchObject({
      name: 'Cafe\u0301',
    })
    const { id } = await webInvoke<{ id: string }>('trash_item', { path: '/Cafe\u0301', kind: 'space' })
    await webInvoke('create_space', { name: 'Caf\u00e9' })
    expect(await webInvoke('restore_trash', { id })).toBe('/Cafe\u0301 3')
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
  test('and a folder too, unless it or one above it was deleted since (lxorb/orden-issues#3348)', async () => {
    await write('/Notes/Work/In/Old.md', 'old')
    const old = await trash('/Notes/Work/In/Old.md')
    await trash('/Notes/Work', 'folder')
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 2)
    await write('/Notes/Work/In/New.md', 'new')
    const now = await trash('/Notes/Work/In/New.md')
    await webInvoke('create_folder', { path: '/Notes/Work/In' })
    await rename('/Notes/Work/In', '/Notes/Work/Out')
    expect([await restore(old.id), await restore(now.id)]).toEqual(['/Notes/Work/In/Old.md', '/Notes/Work/Out/New.md'])
  })
  test.each<[string, () => Promise<unknown>]>([
    ['trashed', () => trash('/Notes/In/Read me.md')],
    ['deleted', () => overRead(webInvoke, 'delete_note', { path: '/Notes/In/Read me.md' })],
    ['let go', () => overRead(webInvoke, 'let_go_note', { path: '/Notes/In/Read me.md' })],
    ['moved to another space', () => rename('/Notes/In/Read me.md', '/Work/Read me.md')],
    ['deleted with its folder', () => goneForGood('/Notes/In', 'folder')],
  ])(
    'stay when their last note is %s, the first one of a browser too, until they are deleted themselves (lxorb/orden-issues#2552)',
    async (_how, going) => {
      await put('/Notes/In/Read me.md', 'welcome')
      const id = await webInvoke('root_identity', { path: '/Notes' })
      await going()
      expect(await names()).toContain('/Notes')
      expect(id).toBeTypeOf('string')
      expect(await webInvoke('root_identity', { path: '/Notes' })).toBe(id)
      await goneForGood('/Notes', 'space')
      expect(await names()).not.toContain('/Notes')
      expect(await webInvoke('root_identity', { path: '/Notes' })).toBeNull()
    },
  )
  test('are dropped unless they hold what the look the drop was decided on has not seen', async () => {
    await write('/Notes/Plan.md', 'ship it')
    await write('/Notebook/Kept.md', 'beside')
    const look = () => webInvoke('look_space', { path: '/Notes' })
    for (const change of [
      () => rename('/Notebook/Kept.md', '/Notes/Kept.md'),
      () => webInvoke('set_file_times', { path: '/Notes/Plan.md', modified: 1000, created: 1000 }),
    ]) {
      const before = await look()
      await change()
      expect(await webInvoke('drop_space', { path: '/Notes', look: before, of: 'alice' })).toBe(false)
    }
    expect(await names()).toContain('/Notes')
    expect(await webInvoke('drop_space', { path: '/Notes', look: await look(), of: 'alice' })).toBe(true)
    expect(await names()).toEqual(['/Notebook'])
  })
  test('take the deleted notes along that the look names, and leave the others in the trash as those of who left', async () => {
    await write('/Notes/Old.md', 'the account has these')
    await write('/Notes/Mine.md', 'nobody else has these')
    const { id: old } = await trash('/Notes/Old.md')
    const { id: mine } = await trash('/Notes/Mine.md')
    const { id: draft } = await webInvoke<{ id: string }>('trash_words', { path: '/Notes/Idea.md', content: 'a draft' })
    const look = await webInvoke<[string, string][]>('look_space', { path: '/Notes' })
    expect(look.map(([path]) => path)).toContain(`/.trash/${mine}/Mine.md`)
    const known = look.filter(([path]) => !path.startsWith('/.trash/') || path.includes(old))
    expect(await webInvoke('drop_space', { path: '/Notes', look: known, of: 'alice' })).toBe(true)
    const left = await webInvoke<{ id: string; of?: string }[]>('list_trash')
    expect(left.map(({ id, of }) => `${id} ${of}`).sort()).toEqual([`${mine} alice`, `${draft} alice`].sort())
    expect(await got(`/.trash/${mine}/Mine.md`)).toBe('nobody else has these')
  })
  test('are refused, and so is a place in none, by every command for a note or a folder (lxorb/orden-issues#2552)', async () => {
    await write('/Notes/Notes.md', 'home')
    await write('/Notes/Work/Plan.md', 'ship it')
    const before = await held()
    for (const refused of [
      () => rename('/Notes', '/Overview'),
      () => rename('/Notes/Work', '/Work'),
      () => copy('/Notes/Work', '/Work'),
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
    await put('/.trash/1/a.md', 'words')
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
  test('gives its room back when the browser takes no more', async () => {
    await write('/Notes/Idea.md', 'first')
    const { id } = await trash('/Notes/Idea.md')
    const full = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
      throw new DOMException('', 'QuotaExceededError')
    })
    await webInvoke('purge_trash', { ids: [id] })
    full.mockRestore()
    expect([await binned(), await held()]).toEqual([[], {}])
  })
})
describe('the tree', () => {
  test('holds every kind a tab can hold, and a page only in the desktop app, which alone can show it', async () => {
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
    const names = async () => (await treeOf()).children.map((one) => one.name)
    await write('/Notes/Site.html')
    expect((await names()).sort()).toEqual(Object.values(kinds).sort())
    desk.yes = true
    expect(await names()).toContain('Site.html')
    desk.yes = false
  })
})
describe('a pasted picture', () => {
  const save = (name: string, more = {}) =>
    webInvoke<string>('save_asset', { notePath: '/Notes/Work/Plan.md', folder: '', name, bytes: [1], ...more })
  test('goes in the folder asked for, inside the space, and is named relative to the note', async () => {
    expect(await save('a/b.png', { folder: undefined })).toBe('assets/a-b.png')
    expect(await save('pic.png', { folder: '../assets' })).toBe('../assets/pic.png')
    expect(await save('CON.png')).toBe('CON.png')
    for (const folder of ['../../elsewhere', '../../Other/assets'])
      await expect(save('x.png', { folder })).rejects.toThrow()
    expect(
      Object.keys(await held())
        .filter((path) => !path.endsWith('.keep'))
        .sort(),
    ).toEqual(['/Notes/Work/CON.png', '/Notes/Work/assets/a-b.png', '/Notes/assets/pic.png'])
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
test('a command the browser lacks hides its feature, and one nobody stood in for says so', async () => {
  expect(await webInvoke('owner_can')).toBe(false)
  await expect(webInvoke('open_the_pod_bay_doors')).rejects.toThrow()
})
describe('the welcome note', () => {
  test('is written on a first visit alone, into the default space, once the setup is noted as owed', async () => {
    const first: (string | null)[] = []
    const owe = () => void first.push(localStorage.getItem('orden:seeded'))
    await seed(owe)
    const [path = ''] = Object.keys(await held())
    expect(path).toMatch(new RegExp(`^${seedSpaceRoot()}/`))
    await overRead(webInvoke, 'delete_note', { path })
    await seed(owe)
    expect(await held()).toEqual({})
    expect(first).toEqual([null])
  })
  test('is not written to a device that already had notes, nor once that is empty', async () => {
    await write('/Notes/Mine.md', 'mine')
    await seed()
    await overRead(webInvoke, 'delete_note', { path: '/Notes/Mine.md' })
    await seed()
    expect(seedSpaceRoot()).toBeNull()
    expect(await held()).toEqual({})
  })
})
test('a search finds what the store holds at that moment, after each note written and each one let go', async () => {
  const { space } = await import('./space-cache')
  const found = async () => {
    const names: string[] = []
    await space.each(rowsAt('/Notes'), '/Notes', (note) => names.push(`${note.name} ${note.body}`) > 0)
    return names
  }
  for (const name of ['A', 'B', 'C']) await write(`/Notes/${name}.md`, 'one')
  expect(await found()).toEqual(['A.md one', 'B.md one', 'C.md one'])
  await write('/Notes/A.md', 'two')
  expect(await found()).toEqual(['A.md two', 'B.md one', 'C.md one'])
  for (const left of [['A.md two', 'B.md one'], ['A.md two'], []]) {
    await overRead(webInvoke, 'delete_note', { path: `/Notes/${['A', 'B', 'C'][left.length]}.md` })
    expect(await found()).toEqual(left)
  }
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
    const asked = vi.spyOn(words, 'at')
    await work()
    const rows = await Promise.all(asked.mock.results.map((one) => one.value as ReturnType<typeof words.at>))
    asked.mockRestore()
    return rows
  }
  test('answers every note in order, in chunks of about one length, a longer plane on its own', async () => {
    for (let at = 0; at < 150; at++) await write(numbered(at), `see [[note-000]]\n${page}`)
    await write('/Notes/note-050.canvas', drawn)
    await write('/Notes/note-060.pages', drawn)
    let found: SpaceLinks = { notes: [], files: [] }
    const read = await chunks(async () => (found = await scan()))
    for (const rows of read.filter((one) => one.length > 1)) {
      expect(rows.reduce((sum, row) => sum + row.content.length, 0)).toBeLessThanOrEqual(AT_ONCE)
    }
    const notes = read.flat().filter((row) => row.path.endsWith('.md'))
    expect(notes.map((row) => row.path)).toEqual(Array.from({ length: 150 }, (_, at) => numbered(at)))
    const plane = found.notes.find((one) => one.path === 'note-050.canvas')
    expect([plane?.icon, plane?.links.map((link) => link.target)]).toEqual(['rocket', ['/note-001.md']])
    expect(found.files).toEqual(['note-050.canvas', 'note-060.pages'])
    expect(found.notes).toHaveLength(152)
    expect(found.notes[5]?.links).toHaveLength(1)
  })
  test('reads a note again once it was written, whatever day it says, and no other note', async () => {
    for (let at = 0; at < 200; at++) await write(numbered(at), `see [[one]]\n${page}`)
    await rowsAt('/').stamp(numbered(7), 5, 5)
    const first = await scan()
    await write(numbered(7), `see [[two]]\n${page}`)
    await rowsAt('/').stamp(numbered(7), 5, 5)
    let second = first
    expect((await chunks(async () => (second = await scan()))).flat().map((row) => row.path)).toEqual([numbered(7)])
    expect(second.notes.map((one) => one.links[0]?.target)).toEqual(
      first.notes.map((_, at) => (at === 7 ? 'two' : 'one')),
    )
    await overRead(webInvoke, 'delete_note', { path: numbered(7) })
    expect((await scan()).notes).toEqual(second.notes.filter((_, at) => at !== 7))
  })
  test('marks a note anew when it is written or has another name, and not when only its folder does', async () => {
    const marks = async () => {
      const { notes } = await scan()
      const listed = await webInvoke<unknown[]>('list_stamps', { root: '/Notes' })
      for (const { path, stamp } of notes) expect(listed).toContainEqual({ path: `/Notes/${path}`, stamp })
      return notes.map((one) => one.stamp?.mark)
    }
    await write('/Notes/Old/Plan.md', 'x')
    await older('stats', (rows) => rows.put({ path: '/Notes/Old/Plan.md', modified: 1, created: 1 }))
    await older('files', (rows) => rows.put({ path: '/Notes/Old/Plan.md', content: 'x', modified: 1, created: 1 }))
    const seen = await marks()
    await rename('/Notes/Old', '/Notes/New')
    expect(await marks()).toEqual(seen)
    await rename('/Notes/New/Plan.md', '/Notes/New/Other.md')
    seen.push(...(await marks()))
    await write('/Notes/New/Other.md', 'x')
    seen.push(...(await marks()))
    expect(new Set(seen).size).toBe(3)
  })
  test('keeps nothing it read of a note that was written over, or whose space is gone', async () => {
    for (const name of ['Locked', 'Plan']) await write(`/Notes/${name}.md`, `# ${name}`)
    await scan()
    const kept = async () => (await rowsAt('/').scans.below('/Notes')).map((one) => one.path)
    expect(await kept()).toEqual(['/Notes/Locked.md', '/Notes/Plan.md'])
    await write('/Notes/Locked.md', 'sealed')
    expect(await kept()).toEqual(['/Notes/Plan.md'])
    await goneForGood('/Notes', 'space')
    expect(await kept()).toEqual([])
  })
  test('waits for no cache that does not answer, neither with a save nor with what the notes say', async () => {
    await new Promise((done) => (indexedDB.deleteDatabase('orden-scans').onsuccess = done))
    const open = indexedDB.open.bind(indexedDB)
    const stuck = vi
      .spyOn(indexedDB, 'open')
      .mockImplementation((name, version) => (name === 'orden-scans' ? ({} as IDBOpenDBRequest) : open(name, version)))
    await write('/Notes/Plan.md', '# Plan')
    desk.waits = false
    expect((await scan()).notes.map((one) => one.headings)).toEqual([['Plan']])
    desk.waits = true
    stuck.mockRestore()
  })
  test('learns what an older listing did not know, takes its word on no plane, and reads by it from then on', async () => {
    for (let at = 0; at < 200; at++) await write(numbered(at), page)
    await write('/Notes/Board.canvas', drawn)
    await older('stats', (rows) => {
      for (let at = 0; at < 200; at++) rows.put({ path: numbered(at), modified: 1, created: 1 })
      rows.put({ path: '/Notes/Board.canvas', modified: 1, created: 1, plane: { icon: 'flag', links: [] } })
    })
    await older('files', (rows) => {
      for (let at = 0; at < 200; at++) rows.put({ path: numbered(at), content: page, modified: 1, created: 1 })
      rows.put({ path: '/Notes/Board.canvas', content: drawn, modified: 1, created: 1 })
    })
    let said: SpaceLinks | undefined
    const first = await chunks(async () => (said = await scan()))
    expect(said?.notes[0]?.icon).toBe('rocket')
    expect(first.map((rows) => rows.length)).toEqual([1, 128, 72])
    expect(await chunks(scan)).toEqual([])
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
    await overRead(webInvoke, 'delete_note', { path: '/Notes/Plan.md' })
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
      await overRead(webInvoke, 'delete_note', { path: '/Notes/Plan.md' })
    }
  })
  test('is deleted with nothing read, and with no line', async () => {
    const line = away(false)
    expect(await webInvoke('delete_note', { path: '/Notes/Plan.md', was: 'none' })).toBeNull()
    expect(line.asked).toEqual([])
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
      await goneForGood('/Notes', 'space')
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
  })
})
test('the scratchpad brings the words written under the old name, never over one already here, and else starts empty', async () => {
  const [now, former] = ['/.orden/Scratchpad.md', '/.nib/Scratchpad.md']
  await write(former, 'kept words')
  const ask = () => webInvoke('own_place', { which: 'scratchpad' })
  expect(await Promise.all([ask(), ask()])).toEqual([now, now])
  expect(await held()).toEqual({ [now]: 'kept words' })
  await write(former, 'older words')
  await webInvoke('own_place', { which: 'scratchpad' })
  expect(await held()).toEqual({ [now]: 'kept words', [former]: 'older words' })
  for (const path of [now, former]) await overRead(webInvoke, 'delete_note', { path })
  await carryScratchpad()
  expect(await held()).toEqual({})
  await webInvoke('own_place', { which: 'scratchpad' })
  expect(await held()).toEqual({ [now]: '' })
  await overRead(webInvoke, 'delete_note', { path: now })
  await write(former, 'never opened')
  await carryScratchpad()
  expect(await held()).toEqual({ [now]: 'never opened' })
})
