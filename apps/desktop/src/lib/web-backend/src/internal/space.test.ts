import 'fake-indexeddb/auto'
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest'
import { contentsOf, type Read, sentWas, type Token, wasOf } from '@orden/contracts'
import { sha256 } from '../../../platform/src/api'
import { webInvoke as webWholly } from '../web/commands'
import { meta, rowsAt } from '../web/store'
import { InternalFolder } from './folder'
import { insideOf, MemoryBytes, MemoryCrate, mountFolder } from './memory'
import { internalInvoke as wholly } from './route'
import { inShort, overRead, saved } from '../../../../../test/look'

const hashing = vi.hoisted(() => ({ next: null as null | (() => Promise<unknown>) }))
vi.mock('../../../platform/src/api', async (load) => {
  const real = await load<{ sha256: (data: string | Uint8Array | ArrayBuffer) => Promise<string> }>()
  return {
    sha256: async (data: string | Uint8Array | ArrayBuffer) => {
      const hash = await real.sha256(data)
      const meanwhile = hashing.next
      hashing.next = null
      await meanwhile?.()
      return hash
    },
  }
})
vi.mock('./work', () => ({
  workingFolder: (path: string) =>
    Promise.resolve(path.includes('Plans') ? 'C:\\Users\\me\\Orden\\.orden\\.work\\Plans\\Work' : null),
  onlyWorkingFolder: (path: string) =>
    path.endsWith('Work')
      ? Promise.resolve('C:\\Users\\me\\Orden\\.orden\\.work\\Plans\\Work')
      : Promise.reject(new Error('not there')),
}))
vi.mock('../../../crate/src/native', () => ({
  invoke: (command: string, args?: Record<string, unknown>) => crate.invoke(command, args),
  asked: (command: string, args?: Record<string, unknown>) => crate.invoke(command, args),
}))
const [webInvoke, internalInvoke] = [inShort(webWholly), inShort(wholly)]
const write = (path: string, content: string) => saved(webInvoke, path, content)
const DISK = '/d/Desk'
const crate = new MemoryCrate('/d')
const atLanding = (run: (path: string) => unknown) => {
  crate.before = async (command, args) => {
    if (command !== 'write_bytes') return
    crate.before = null
    await run(String(args.path))
  }
}
const WEB = '/internal-t'
const undo: (() => void)[] = []
afterEach(() => {
  for (const one of undo.splice(0)) one()
  crate.clear()
  crate.before = null
})
async function mounted(root = 'C:\\Users\\me\\Orden\\Plans', web = WEB) {
  const bytes = new MemoryBytes()
  let keys = 0
  let clock = 1000
  const folder = await InternalFolder.open('one', bytes, {
    now: () => (clock += 1),
    key: () => `k${String((keys += 1))}`,
    foldsCase: true,
    formerGoes: () => Promise.resolve(true),
  })
  undo.push(mountFolder(root, web, folder))
  return { bytes, folder, root }
}
const keyAt = async (folder: InternalFolder, path: string) => (await folder.at(path))?.key
interface Entry {
  name: string
  path: string
  is_dir: boolean
  children: Entry[]
}
describe('a root this browser or Orden keeps', () => {
  test('is the same one after a restart, and another once its index is a new one', async () => {
    const { bytes, folder } = await mounted()
    const known = await folder.identity()
    expect(known).toBeTypeOf('string')
    const open = (from: MemoryBytes) =>
      InternalFolder.open('one', from, {
        now: () => 1,
        key: () => crypto.randomUUID(),
        foldsCase: true,
        formerGoes: () => Promise.resolve(true),
      })
    const again = await open(bytes)
    expect(await again.identity()).toBe(known)
    await again.write('Plan.md', 'ship it')
    expect(await (await open(bytes)).identity()).toBe(known)
    expect(await (await open(new MemoryBytes())).identity()).not.toBe(known)
  })
  test('in the browser store is the same one until that store is a new one, and none where no space is (lxorb/orden-issues#2552)', async () => {
    const { path } = await webInvoke<{ path: string }>('create_space', { name: 'Told' })
    const ask = () => webInvoke<string | null>('root_identity', { path })
    expect(await webInvoke('root_identity', { path: '/Nowhere' })).toBeNull()
    const [known, too] = await Promise.all([ask(), ask()])
    expect(known).toBeTypeOf('string')
    expect(too).toBe(known)
    expect(await ask()).toBe(known)
    await meta.remove('identity')
    expect(await ask()).not.toBe(known)
    await webInvoke('rename_space', { from: path, name: 'Moved' })
    expect(await ask()).toBeNull()
  })
})
describe('a space Orden keeps, through the file commands', () => {
  test('answers at its address and under it, not beside it, and only while it is open', async () => {
    await mounted()
    const own = rowsAt('/')
    const kept = () => [WEB, `${WEB}/a.md`, `${WEB} two/a.md`, '/a.md'].map((path) => rowsAt(path) !== own)
    expect(kept()).toEqual([true, true, false, false])
    for (const one of undo.splice(0)) one()
    expect(kept()).toEqual([false, false, false, false])
  })
  test('a file renamed to another kind has its bytes under that ending, and is the same file to sync', async () => {
    const { bytes, folder } = await mounted()
    await overRead(webInvoke, 'write_bytes', { path: `${WEB}/photo.png`, base64: 'aGk=' })
    const was = await keyAt(folder, 'photo.png')
    const told: unknown[] = []
    folder.heard((changes) => told.push(...changes))
    await webInvoke('rename_note', { from: `${WEB}/photo.png`, to: `${WEB}/Plan.md` })
    await write(`${WEB}/Plan.md`, 'words')
    expect([...bytes.blobs.keys()]).toEqual([expect.stringMatching(/\.md$/)])
    await webInvoke('rename_note', { from: `${WEB}/Plan.md`, to: `${WEB}/Plan` })
    await webInvoke('rename_note', { from: `${WEB}/Plan`, to: `${WEB}/cat.png` })
    expect([...bytes.blobs.keys()]).toEqual([expect.stringMatching(/\.png$/)])
    expect(await folder.readText('cat.png')).toBe('words')
    expect(told).toHaveLength(4)
    for (const one of told) expect(one).toMatchObject({ id: was })
  })
  test('marks a note anew when it has another name, and not when only its folder does', async () => {
    await mounted()
    const mark = async () => {
      const { notes } = await webInvoke<{ notes: { stamp: { mark: string } }[] }>('scan_links', { root: WEB })
      return notes.map((one) => one.stamp.mark)
    }
    await write(`${WEB}/Old/Plan.md`, '# Plan')
    const was = await mark()
    await webInvoke('rename_note', { from: `${WEB}/Old`, to: `${WEB}/New` })
    expect(await mark()).toEqual(was)
    await webInvoke('rename_note', { from: `${WEB}/New/Plan.md`, to: `${WEB}/New/Other.md` })
    expect(await mark()).not.toEqual(was)
  })
  test('copies under new keys, and deletes a folder with everything in it', async () => {
    const { bytes, folder } = await mounted()
    await write(`${WEB}/Work/Plan.md`, 'ship it')
    await webInvoke('create_folder', { path: `${WEB}/Work/Empty` })
    await webInvoke('copy_path', { from: `${WEB}/Work`, to: `${WEB}/Copy` })
    expect(await keyAt(folder, 'Copy/Plan.md')).not.toBe(await keyAt(folder, 'Work/Plan.md'))
    expect((await folder.at('Copy/Empty'))?.key).toBeNull()
    const held = { 'Plan.md': (await folder.at('Work/Plan.md'))?.modified, 'Empty/': 0 }
    expect(await webInvoke('trash_item', { path: `${WEB}/Work`, kind: 'folder', held })).toBeNull()
    expect((await folder.list()).map((one) => one.path)).toEqual(['Copy', 'Copy/Empty', 'Copy/Plan.md'])
    expect([bytes.blobs.size, await folder.readText('Copy/Plan.md')]).toEqual([1, 'ship it'])
  })
})
describe('the call to the crate, on a desktop', () => {
  test('a path in a kept space is answered by its folder, spelled as the app spells it', async () => {
    const { root } = await mounted()
    await saved(internalInvoke, `${root}\\Work\\Plan.md`, 'ship it')
    const over = { path: `${root}\\Work\\Plan.md`, content: 'mine', was: 'none' }
    expect(await internalInvoke('write_note', over)).toBe('changed')
    const binned = { path: over.path, kind: 'note', was: { token: 'x' } }
    expect(await internalInvoke('trash_item', binned)).toBe('changed')
    expect(await internalInvoke('read_note', { path: over.path })).toBe('ship it')
    const tree = await internalInvoke<Entry>('read_tree', { root })
    expect(tree.name).toBe('Plans')
    expect(tree.path).toBe(root)
    expect(tree.children[0]?.path).toBe(`${root}\\Work`)
    expect(tree.children[0]?.children[0]?.path).toBe(`${root}\\Work\\Plan.md`)
    expect(await internalInvoke('file_stamp', { path: `${root}\\Work\\Plan.md` })).toEqual({
      modified: 1002,
      created: 1002,
      len: 7,
    })
    const times = { path: `${root}\\Work\\Plan.md`, modified: 1_600_000_000_000, created: 1_500_000_000_000 }
    expect((await import('./roots')).forInternal('set_file_times', times)).toBe(true)
    await internalInvoke('set_file_times', times)
    expect(await internalInvoke('file_stamp', { path: times.path })).toEqual({
      modified: 1_600_000_000_000,
      created: 1_500_000_000_000,
      len: 7,
    })
    const { forInternal } = await import('./roots')
    expect(forInternal('file_there', { path: `${root}\\Work\\Plan.md` })).toBe(true)
    expect(await internalInvoke('file_there', { path: `${root}\\Work\\Plan.md` })).toBe(true)
    expect(await internalInvoke('file_there', { path: root })).toBe(true)
    expect(await internalInvoke('root_there', { path: root })).toBe(true)
    const known = await internalInvoke('root_identity', { path: root })
    expect(known).toBeTypeOf('string')
    expect(await internalInvoke('root_identity', { path: root })).toBe(known)
    expect(await internalInvoke('root_identity', { path: `${root}\\Work` })).toBeNull()
    const plan = `${root}\\Work\\Plan.md`
    expect(forInternal('held_at', { path: plan })).toBe(true)
    expect(await internalInvoke('held_at', { path: plan })).toEqual({ root, written: root, path: plan })
    expect(await internalInvoke('held_at', { path: `${root}\\Work` })).toBeNull()
    expect(await internalInvoke('held_at', { path: `${root}\\Gone.md` })).toBeNull()
    expect(crate.calls).toEqual([])
  })
  test('Recently deleted lists both, and each item is put back by whoever holds it', async () => {
    const { root } = await mounted()
    crate.trash.push({ id: 'disk-1', kind: 'note', name: 'Old.md', from: '/d/Old.md', trashedAt: 1 })
    await saved(internalInvoke, `${root}\\Plan.md`, 'x')
    const item = await internalInvoke<{ id: string; from: string }>('trash_item', {
      path: `${root}\\Plan.md`,
      kind: 'note',
    })
    expect(item.from).toBe(`${root}\\Plan.md`)
    const listed = await internalInvoke<{ id: string; from: string }[]>('list_trash', {})
    expect(listed.map((one) => [one.id, one.from])).toEqual([
      [item.id, `${root}\\Plan.md`],
      ['disk-1', '/d/Old.md'],
    ])
    expect(await internalInvoke('restore_trash', { id: item.id })).toBe(`${root}\\Plan.md`)
    await internalInvoke('restore_trash', { id: 'disk-1' })
    expect(crate.calls.map((one) => one.command)).toContain('restore_trash')
  })
  test('a shell in a kept space starts in its working folder, and nothing else reaches the disk', async () => {
    const { forInternal } = await import('./roots')
    const { root } = await mounted()
    expect(forInternal('pty_spawn', { folder: `${root}\\Work` })).toBe(true)
    expect(forInternal('pty_spawn', { folder: 'C:\\Users\\me' })).toBe(false)
    await internalInvoke('pty_spawn', { id: 't1', folder: `${root}\\Work` })
    expect(crate.calls).toEqual([
      {
        command: 'pty_spawn',
        args: { id: 't1', folder: 'C:\\Users\\me\\Orden\\.orden\\.work\\Plans\\Work' },
      },
    ])
    expect(await internalInvoke('same_pdf', { from: '/tmp/Paper.pdf', space: root })).toBeNull()
    expect(crate.calls).toHaveLength(1)
  })
  test('a shell asked for in one folder of a kept space only starts there or not at all', async () => {
    const { forInternal } = await import('./roots')
    const { root } = await mounted()
    const only = (folder: string) => ({ id: 't1', folder: { only: folder } })
    expect(forInternal('pty_spawn', only(`${root}\\Work`))).toBe(true)
    expect(forInternal('pty_spawn', only('C:\\Users\\me'))).toBe(false)
    await internalInvoke('pty_spawn', only(`${root}\\Work`))
    expect(crate.calls.map((one) => one.args)).toEqual([only('C:\\Users\\me\\Orden\\.orden\\.work\\Plans\\Work')])
    await expect(internalInvoke('pty_spawn', only(`${root}\\Gone`))).rejects.toThrow('not there')
    expect(crate.calls).toHaveLength(1)
  })
})

const MED = {
  Cells: null,
  'Cells/Cells.md': 'cells',
  'Cells/Empty': null,
  'Cells/cat.png': '\u0001\u0002',
  Genetics: null,
  'Genetics/Genetics.md': 'DMD',
  'Paper.pdf': '\u0003\u0004',
  'Paper.pdf.highlights.json': '[1]',
  'Svenska.md': 'hej',
}
interface Side {
  root: string
  folder: InternalFolder | null
}
const PLANS = '/k/Plans'
const desk: Side = { root: DISK, folder: null }
const kept = async (root = PLANS, web = WEB): Promise<Side> => ({ root, folder: (await mounted(root, web)).folder })
async function seeded({ root, folder }: Side) {
  crate.fill(`${root}/Med`, folder ? {} : MED)
  if (!folder) return
  const coming = Object.entries(MED).map(([path, text]) => ({
    rest: `/${path}`,
    take: text === null ? null : () => Promise.resolve({ bytes: new TextEncoder().encode(text) }),
  }))
  await folder.bring('Med', [{ rest: '', take: null }, ...coming])
}
async function held({ root, folder }: Side, top: string) {
  if (!folder) return crate.has(`${root}/${top}`) ? crate.inside(`${root}/${top}`) : null
  const all = Object.entries(await insideOf(folder)).filter(([path]) => path.startsWith(`${top}/`))
  return (await folder.at(top))
    ? Object.fromEntries(all.map(([path, text]) => [path.slice(top.length + 1), text]))
    : null
}
describe.each<[string, () => Promise<[Side, Side]>]>([
  ['within one kept space', () => kept().then((one) => [one, one])],
  ['from one kept space into another', async () => [await kept(), await kept('/k/School', '/internal-u')]],
  ['from a kept space onto the disk', async () => [await kept(), desk]],
  ['from the disk into a kept space', async () => [desk, await kept()]],
])('a folder of folders moved %s', (_, sides) => {
  test('arrives whole, every word, byte and date, and leaves nothing behind to move again', async () => {
    const [from, to] = await sides()
    const old = { modified: 1_600_000_000_000, created: 1_500_000_000_000 }
    const stamp = (top: string) => internalInvoke('file_stamp', { path: `${to.root}/${top}/Svenska.md` })
    const go = (command: string, top: string) =>
      internalInvoke(command, { from: `${from.root}/Med`, to: `${to.root}/${top}` })
    await seeded(from)
    await internalInvoke('set_file_times', { path: `${from.root}/Med/Svenska.md`, ...old })
    await go('copy_path', 'Copy')
    expect([await held(from, 'Med'), await held(to, 'Copy')]).toEqual([MED, MED])
    expect(await stamp('Copy')).not.toMatchObject(old)
    await go('rename_note', 'Moved')
    expect([await held(from, 'Med'), await held(to, 'Moved')]).toEqual([null, MED])
    expect(await stamp('Moved')).toMatchObject(old)
    await seeded(from)
    await go('rename_note', 'Moved 2')
    expect([await held(from, 'Med'), await held(to, 'Moved 2')]).toEqual([null, MED])
  })
})
test('a folder whose way between a kept space and the disk is cut short is not there at all, and goes the next time', async () => {
  const { bytes, folder } = await mounted(PLANS)
  await seeded(desk)
  const write = bytes.write.bind(bytes)
  let writes = 0
  bytes.write = (key, what) => ((writes += 1) === 3 ? Promise.reject(new Error('the disk is full')) : write(key, what))
  const into = () => internalInvoke('rename_note', { from: `${DISK}/Med`, to: `${PLANS}/Moved` })
  await expect(into()).rejects.toThrow('the disk is full')
  expect([await folder.list(), bytes.blobs.size]).toEqual([[], 0])
  await into()
  expect(await held({ root: PLANS, folder }, 'Moved')).toEqual(MED)
  atLanding(() => Promise.reject(new Error('the disk is full')))
  const out = () => internalInvoke('rename_note', { from: `${PLANS}/Moved`, to: `${DISK}/Back` })
  await expect(out()).rejects.toThrow('the disk is full')
  expect(crate.inside(DISK)).toEqual({})
  vi.spyOn(folder, 'remove').mockRejectedValue(new Error('in use'))
  await out()
  expect(await held(desk, 'Back')).toEqual(MED)
})
test('a note moved onto the disk never writes over a file that lands at its name, and stays where it was', async () => {
  const { folder } = await mounted(PLANS)
  await write(`${WEB}/Plan.md`, 'mine')
  atLanding((path) => crate.put(path, 'theirs'))
  const going = internalInvoke('rename_note', { from: `${PLANS}/Plan.md`, to: `${DISK}/Plan.md` })
  await expect(going).rejects.toThrow('something already lives there')
  expect(crate.inside(DISK)).toEqual({ 'Plan.md': 'theirs' })
  expect(await folder.at('Plan.md')).not.toBeNull()
})
test.each(['rename_note', 'copy_path'])('a device name held by a kept space reaches no disk by %s', async (command) => {
  const { folder } = await mounted(PLANS)
  for (const path of ['nul.md', 'Trip/a.md', 'Trip/CON.md']) await write(`${WEB}/${path}`, 'mine')
  const was = await insideOf(folder)
  for (const one of ['nul.md', 'Trip'])
    await expect(internalInvoke(command, { from: `${PLANS}/${one}`, to: `${DISK}/${one}` })).rejects.toThrow('a device')
  expect(crate.inside(DISK)).toEqual({})
  expect(await insideOf(folder)).toEqual(was)
})
test('a note written to while it is moved out of a kept space, or into one, stays with its new words, the copy with the old', async () => {
  const { folder } = await mounted(PLANS)
  await write(`${WEB}/Plan.md`, 'old')
  atLanding(() => write(`${WEB}/Plan.md`, 'new'))
  await internalInvoke('rename_note', { from: `${PLANS}/Plan.md`, to: `${DISK}/Plan.md` })
  expect(crate.inside(DISK)).toEqual({ 'Plan.md': 'old' })
  expect(await folder.readText('Plan.md')).toBe('new')
  const deaf = folder.heard(() => crate.put(`${DISK}/Plan.md`, 'new'))
  await internalInvoke('rename_note', { from: `${DISK}/Plan.md`, to: `${PLANS}/Back.md` })
  deaf()
  expect(crate.inside(DISK)).toEqual({ 'Plan.md': 'new' })
  expect(await folder.readText('Back.md')).toBe('old')
})
const KEPT = '/internal-was'
beforeAll(async () => {
  let keys = 0
  let clock = 1000
  const folder = await InternalFolder.open('was', new MemoryBytes(), {
    now: () => (clock += 1),
    key: () => `w${String((keys += 1))}`,
    foldsCase: true,
    formerGoes: () => Promise.resolve(true),
  })
  mountFolder(KEPT, KEPT, folder)
})
let count = 0
const fresh = (root: string) => `${root}/Note ${String((count += 1))}.md`
async function token(path: string): Promise<Token> {
  const read = await webInvoke<{ token?: Token }>('look_note', { path })
  if (!read.token) throw new Error(`${path} gave no token`)
  return read.token
}
async function words(path: string): Promise<string | null> {
  const read = await webInvoke<{ kind: string; text?: string }>('look_note', { path })
  return read.kind === 'gone' ? null : (read.text ?? read.kind)
}
type Act = readonly [command: string, args: Record<string, unknown>, after: string | null]
const ACTS: Record<string, Act> = {
  note: ['write_note', { content: 'mine' }, 'mine'],
  bytes: ['write_bytes', { bytes: new TextEncoder().encode('mine') }, 'mine'],
  delete: ['delete_note', {}, null],
  bin: ['trash_item', { kind: 'note' }, null],
}
const act = ([command, args]: Act, path: string, was: unknown) => webInvoke<unknown>(command, { path, ...args, was })
const landed = (name: string): unknown => (name === 'bin' ? expect.objectContaining({ kind: 'note' }) : null)
const ROOTS = { 'the browser store': '/Notes', 'a space Orden keeps': KEPT }
describe.each(Object.entries(ROOTS))('in %s, what is compared is what is changed', (_, root) => {
  describe.each(Object.entries(ACTS))('%s', (name, asked) => {
    test('with no file identity, the same bytes put there again are the file that was read', async () => {
      const path = fresh(root)
      await write(path, 'words')
      const was = await token(path)
      await overRead(webInvoke, 'delete_note', { path })
      await write(path, 'words')
      expect(await act(asked, path, { token: was })).toEqual(landed(name))
    })
    test('over a file written to since the read answers changed and keeps what was written', async () => {
      const path = fresh(root)
      await write(path, 'words')
      const was = await token(path)
      await write(path, 'theirs')
      expect(await act(asked, path, { token: was })).toBe('changed')
      expect(await words(path)).toBe('theirs')
    })
    test('over a file deleted since the read answers changed and makes nothing', async () => {
      const path = fresh(root)
      await write(path, 'words')
      const was = await token(path)
      await overRead(webInvoke, 'delete_note', { path })
      expect(await act(asked, path, { token: was })).toBe('changed')
      expect(await words(path)).toBeNull()
    })
    test('over a file renamed since the read answers changed and leaves the moved file', async () => {
      const path = fresh(root)
      const to = `${path}.moved.md`
      await write(path, 'words')
      const was = await token(path)
      await webInvoke('rename_note', { from: path, to })
      expect(await act(asked, path, { token: was })).toBe('changed')
      expect(await words(path)).toBeNull()
      expect(await words(to)).toBe('words')
    })
  })
})
describe('in the browser store, a was', () => {
  test('over a file read as not words and deleted after the compare answers changed and makes nothing', async () => {
    const path = fresh('/Notes')
    await overRead(webInvoke, 'write_bytes', { path, bytes: new Uint8Array([0xff, 0xfe, 0x78]) })
    const was = await token(path)
    hashing.next = () => overRead(webInvoke, 'delete_note', { path })
    expect(await webInvoke('write_note', { path, content: 'mine', was: { token: was } })).toBe('changed')
    expect(await words(path)).toBeNull()
  })
  test('binning a canvas leaves what the index wants of it to be had again once it is put back', async () => {
    const root = `/Planes ${String((count += 1))}`
    const path = `${root}/Board.canvas`
    const plane = { nodes: [], edges: [], orden: { version: 1, icon: 'rocket' } }
    await write(`${root}/Idea.md`, '# idea')
    await write(path, JSON.stringify(plane))
    const was = { token: await token(path) }
    const entry = await webInvoke<{ id: string }>('trash_item', { path, kind: 'note', was })
    expect(await webInvoke('restore_trash', { id: entry.id })).toBe(path)
    const found = await webInvoke<{ notes: { path: string; icon?: string }[] }>('scan_links', { root })
    expect(found.notes.find((one) => one.path === 'Board.canvas')?.icon).toBe('rocket')
  })
  test('over words is those words, so a save hashes nothing, and their hash is had where it is asked for', async () => {
    const path = fresh('/Notes')
    const hashed = vi.fn(() => Promise.resolve())
    await write(path, '\uFEFFwords')
    hashing.next = hashed
    const read = await webInvoke<Read>('look_note', { path })
    expect(await webInvoke('write_note', { path, content: 'mine', was: sentWas(wasOf(read)) })).toBeNull()
    expect(hashed).not.toHaveBeenCalled()
    hashing.next = null
    expect(await contentsOf(read, sha256)).toBe(await sha256(new TextEncoder().encode('\uFEFFwords')))
  })
})
