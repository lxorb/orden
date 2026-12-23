import 'fake-indexeddb/auto'
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest'
import { webInvoke } from '../web/commands'
import { meta, mountRows } from '../web/store'
import { InternalFolder } from './folder'
import { MemoryBytes } from './memory'
import { mountRoot } from './roots'
import { internalRows } from './rows'

const crate = vi.hoisted(() => ({
  calls: [] as { command: string; args: unknown }[],
  disk: new Map<string, Uint8Array | null>(),
  lands: null as null | ((path: string) => unknown),
}))
const hashing = vi.hoisted(() => ({ next: null as null | (() => Promise<unknown>) }))
vi.mock('../../../platform/src/api', async (load) => {
  const real = await load<{ sha256: (data: string | Uint8Array | ArrayBuffer) => Promise<string> }>()
  return {
    ...real,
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
}))
vi.mock('../../../crate/src/native', () => ({
  invoke: (command: string, args: unknown) => {
    crate.calls.push({ command, args })
    const onDisk = diskAnswer(command, args as Record<string, unknown> | undefined)
    if (onDisk) return onDisk
    if (command === 'list_trash')
      return Promise.resolve([{ id: 'disk-1', kind: 'note', name: 'Old.md', from: '/d/Old.md', trashedAt: 1 }])
    return Promise.resolve(null)
  },
}))
const DISK = '/d/Desk'
const under = (path: string, top: string) => path === top || path.startsWith(`${top}/`)
const childrenOf = (top: string) =>
  [...crate.disk.keys()].filter((one) => one.slice(0, one.lastIndexOf('/')) === top).sort()
function diskTree(path: string): unknown {
  const kids = crate.disk.get(path) === null ? childrenOf(path) : []
  return { path, is_dir: crate.disk.get(path) === null, children: kids.map(diskTree) }
}
function diskPut(path: string, bytes: Uint8Array | null) {
  for (let at = path.slice(0, path.lastIndexOf('/')); under(at, DISK); at = at.slice(0, at.lastIndexOf('/'))) {
    if (!crate.disk.has(at)) crate.disk.set(at, null)
  }
  crate.disk.set(path, bytes)
}
function diskAnswer(command: string, args: Record<string, unknown> | undefined): Promise<unknown> | null {
  const asked = args?.path ?? args?.root
  const path = typeof asked === 'string' ? asked : ''
  if (!under(path, DISK)) return null
  const held = crate.disk.get(path)
  switch (command) {
    case 'file_stamp':
      return Promise.resolve(held ? { modified: 1, created: 1, len: held.length } : null)
    case 'read_tree':
      return held === null ? Promise.resolve(diskTree(path)) : Promise.reject(new Error('not a folder'))
    case 'read_file':
      return held ? Promise.resolve(held.slice().buffer) : Promise.reject(new Error('no file'))
    case 'write_bytes':
      if (crate.lands) {
        const landing = crate.lands(path)
        crate.lands = null
        return Promise.resolve(landing).then(() => diskAnswer(command, args))
      }
      if (args?.was === 'none' && crate.disk.has(path)) return Promise.resolve('changed')
      diskPut(path, args?.bytes as Uint8Array)
      return Promise.resolve(undefined)
    case 'create_folder':
      diskPut(path, null)
      return Promise.resolve(undefined)
    case 'file_there':
      return Promise.resolve(crate.disk.has(path))
    case 'look_note':
      return Promise.resolve(held ? { kind: 'unread', token: textOf(held) } : { kind: 'gone' })
    case 'delete_note':
      if (args?.was && (args.was as { token?: string }).token !== (held && textOf(held)))
        return Promise.resolve('changed')
      crate.disk.delete(path)
      return Promise.resolve(undefined)
    case 'remove_empty_folder':
      if (childrenOf(path).length) return Promise.reject(new Error('not empty'))
      crate.disk.delete(path)
      return Promise.resolve(undefined)
    case 'delete_folder':
      for (const one of [...crate.disk.keys()]) if (under(one, path)) crate.disk.delete(one)
      return Promise.resolve(undefined)
    default:
      return Promise.resolve(null)
  }
}
const WEB = '/internal-t'
const undo: (() => void)[] = []
afterEach(() => {
  for (const one of undo.splice(0)) one()
  crate.calls.length = 0
  crate.disk.clear()
})
async function mounted(root = 'C:\\Users\\me\\Orden\\Plans', web = WEB) {
  const bytes = new MemoryBytes()
  let keys = 0
  let clock = 1000
  const folder = await InternalFolder.open('one', bytes, {
    now: () => (clock += 1),
    key: () => `k${String((keys += 1))}`,
    foldsCase: true,
  })
  undo.push(mountRows(web, internalRows(folder, web)))
  undo.push(mountRoot({ root, web, folder }))
  return { bytes, folder, root }
}
const keyAt = async (folder: InternalFolder, path: string) => (await folder.at(path))?.key
interface Entry {
  name: string
  path: string
  is_dir: boolean
  children: Entry[]
}
const names = (entry: Entry): unknown => (entry.is_dir ? { [entry.name]: entry.children.map(names) } : entry.name)
describe('a root this browser or Orden keeps', () => {
  test('is the same one after a restart, and another once its index is a new one', async () => {
    const { bytes, folder } = await mounted()
    const known = await folder.identity()
    expect(known).toBeTypeOf('string')
    const open = (from: MemoryBytes) =>
      InternalFolder.open('one', from, { now: () => 1, key: () => crypto.randomUUID(), foldsCase: true })
    const again = await open(bytes)
    expect(await again.identity()).toBe(known)
    await again.write('Plan.md', 'ship it')
    expect(await (await open(bytes)).identity()).toBe(known)
    expect(await (await open(new MemoryBytes())).identity()).not.toBe(known)
  })
  test('in the browser store is the same one until that store is a new one', async () => {
    const ask = () => webInvoke<string | null>('root_identity', { path: '/Notes' })
    const [known, too] = await Promise.all([ask(), ask()])
    expect(known).toBeTypeOf('string')
    expect(too).toBe(known)
    expect(await ask()).toBe(known)
    await meta.remove('identity')
    expect(await ask()).not.toBe(known)
  })
})
describe('a space Orden keeps, through the file commands', () => {
  test('lists what is written, folders and empty ones too, from its index', async () => {
    const { folder } = await mounted()
    await webInvoke('write_note', { path: `${WEB}/Work/Plan.md`, content: 'ship it' })
    await webInvoke('create_folder', { path: `${WEB}/Empty` })
    await webInvoke('write_bytes', { path: `${WEB}/Work/cat.png`, base64: 'AQI=' })
    const tree = await webInvoke<Entry>('read_tree', { root: WEB, options: { every: true } })
    expect(tree.children.map(names)).toEqual([{ Empty: [] }, { Work: ['cat.png', 'Plan.md'] }])
    expect(await webInvoke('read_note', { path: `${WEB}/Work/Plan.md` })).toBe('ship it')
    expect((await folder.at('Empty'))?.key).toBeNull()
    expect(await webInvoke('path_exists', { path: `${WEB}/Work/cat.png` })).toBe(true)
  })
  test('renames a folder as one step: every key stays and no byte is written again', async () => {
    const { bytes, folder } = await mounted()
    await webInvoke('write_note', { path: `${WEB}/Work/Plan.md`, content: 'ship it' })
    await webInvoke('write_bytes', { path: `${WEB}/Work/cat.png`, base64: 'AQI=' })
    const plan = await keyAt(folder, 'Work/Plan.md')
    const cat = await keyAt(folder, 'Work/cat.png')
    const written = bytes.writes
    await webInvoke('rename_note', { from: `${WEB}/Work`, to: `${WEB}/Done` })
    expect(bytes.writes).toBe(written)
    expect(await keyAt(folder, 'Done/Plan.md')).toBe(plan)
    expect(await keyAt(folder, 'Done/cat.png')).toBe(cat)
    expect(await folder.at('Work')).toBeNull()
  })
  test('a PDF takes its highlights along, and a notebook its paper', async () => {
    const { folder } = await mounted()
    await webInvoke('write_bytes', { path: `${WEB}/Paper.pdf`, base64: 'AQI=' })
    await webInvoke('write_highlights', { path: `${WEB}/Paper.pdf`, content: '[1]' })
    await webInvoke('write_note', { path: `${WEB}/Talk.pages`, content: '{}' })
    await webInvoke('write_bytes', { path: `${WEB}/Talk.pages.pdf`, base64: 'AQI=' })
    const paper = await keyAt(folder, 'Talk.pages.pdf')
    await webInvoke('rename_note', { from: `${WEB}/Paper.pdf`, to: `${WEB}/Read.pdf` })
    await webInvoke('rename_note', { from: `${WEB}/Talk.pages`, to: `${WEB}/Slides.pages` })
    expect(await webInvoke('read_highlights', { path: `${WEB}/Read.pdf` })).toBe('[1]')
    expect(await keyAt(folder, 'Slides.pages.pdf')).toBe(paper)
    expect((await folder.list()).map((one) => one.path)).toEqual([
      'Read.pdf',
      'Read.pdf.highlights.json',
      'Slides.pages',
      'Slides.pages.pdf',
    ])
  })
  test('puts a deleted folder back from Recently deleted under the keys it had', async () => {
    const { bytes, folder } = await mounted()
    await webInvoke('write_note', { path: `${WEB}/Work/Plan.md`, content: 'ship it' })
    const plan = await keyAt(folder, 'Work/Plan.md')
    const item = await webInvoke<{ id: string; from: string }>('trash_item', {
      path: `${WEB}/Work`,
      kind: 'folder',
    })
    expect(item.from).toBe(`${WEB}/Work`)
    expect(await webInvoke('path_exists', { path: `${WEB}/Work` })).toBe(false)
    expect(bytes.texts.has(plan ?? '')).toBe(true)
    expect((await webInvoke<{ id: string }[]>('list_trash')).map((one) => one.id)).toEqual([item.id])
    await webInvoke('create_folder', { path: `${WEB}/Work` })
    expect(await webInvoke('restore_trash', { id: item.id })).toBe(`${WEB}/Work 2`)
    expect(await keyAt(folder, 'Work 2/Plan.md')).toBe(plan)
    expect(await webInvoke('list_trash')).toEqual([])
  })
  test('remembers which deleted notes sync put there and which the reader did', async () => {
    await mounted()
    await webInvoke('write_note', { path: `${WEB}/Gone elsewhere.md`, content: 'theirs' })
    await webInvoke('write_note', { path: `${WEB}/Mine.md`, content: 'mine' })
    await webInvoke('trash_item', { path: `${WEB}/Gone elsewhere.md`, kind: 'note', arrived: true })
    await webInvoke('trash_item', { path: `${WEB}/Mine.md`, kind: 'note' })
    const listed = await webInvoke<{ name: string; arrived?: boolean }[]>('list_trash')
    expect(Object.fromEntries(listed.map((one) => [one.name, one.arrived === true]))).toEqual({
      'Gone elsewhere.md': true,
      'Mine.md': false,
    })
  })
  test('copies under new keys, and deletes a folder with everything in it', async () => {
    const { bytes, folder } = await mounted()
    await webInvoke('write_note', { path: `${WEB}/Work/Plan.md`, content: 'ship it' })
    await webInvoke('create_folder', { path: `${WEB}/Work/Empty` })
    await webInvoke('copy_path', { from: `${WEB}/Work`, to: `${WEB}/Copy` })
    expect(await keyAt(folder, 'Copy/Plan.md')).not.toBe(await keyAt(folder, 'Work/Plan.md'))
    expect((await folder.at('Copy/Empty'))?.key).toBeNull()
    await webInvoke('delete_folder', { path: `${WEB}/Work` })
    expect((await folder.list()).map((one) => one.path)).toEqual(['Copy', 'Copy/Empty', 'Copy/Plan.md'])
    expect([bytes.texts.size + bytes.blobs.size, await folder.readText('Copy/Plan.md')]).toEqual([1, 'ship it'])
  })
  test('takes an empty folder away and leaves one with something in it', async () => {
    const { folder } = await mounted()
    await webInvoke('create_folder', { path: `${WEB}/Empty` })
    await webInvoke('write_note', { path: `${WEB}/Full/Plan.md`, content: 'x' })
    await webInvoke('remove_empty_folder', { path: `${WEB}/Empty` })
    await webInvoke('remove_empty_folder', { path: `${WEB}/Full` })
    expect((await folder.list()).map((one) => one.path)).toEqual(['Full', 'Full/Plan.md'])
  })
})
describe('the call to the crate, on a desktop', () => {
  test('a path in a kept space is answered by its folder, spelled as the app spells it', async () => {
    const { internalInvoke } = await import('./route')
    const { folder, root } = await mounted()
    const all = () => [{ root, web: WEB, folder }]
    await internalInvoke('write_note', { path: `${root}\\Work\\Plan.md`, content: 'ship it' }, all())
    const over = { path: `${root}\\Work\\Plan.md`, content: 'mine', was: 'none' }
    expect(await internalInvoke('write_note', over, all())).toBe('changed')
    const binned = { path: over.path, kind: 'note', was: { token: 'x' } }
    expect(await internalInvoke('trash_item', binned, all())).toBe('changed')
    expect(await internalInvoke('read_note', { path: over.path }, all())).toBe('ship it')
    const tree = await internalInvoke<Entry>('read_tree', { root }, all())
    expect(tree.name).toBe('Plans')
    expect(tree.path).toBe(root)
    expect(tree.children[0]?.path).toBe(`${root}\\Work`)
    expect(tree.children[0]?.children[0]?.path).toBe(`${root}\\Work\\Plan.md`)
    expect(await internalInvoke('file_stamp', { path: `${root}\\Work\\Plan.md` }, all())).toEqual({
      modified: 1001,
      created: 1001,
      len: 7,
    })
    const times = { path: `${root}\\Work\\Plan.md`, modified: 1_600_000_000_000, created: 1_500_000_000_000 }
    expect((await import('./roots')).forInternal('set_file_times', times)).toBe(true)
    await internalInvoke('set_file_times', times, all())
    expect(await internalInvoke('file_stamp', { path: times.path }, all())).toEqual({
      modified: 1_600_000_000_000,
      created: 1_500_000_000_000,
      len: 7,
    })
    expect(await internalInvoke('file_stamp', { path: `${root}\\Work` }, all())).toBeNull()
    const { forInternal } = await import('./roots')
    expect(forInternal('file_there', { path: `${root}\\Work\\Plan.md` })).toBe(true)
    expect(await internalInvoke('file_there', { path: `${root}\\Work\\Plan.md` }, all())).toBe(true)
    expect(await internalInvoke('file_there', { path: `${root}\\Work` }, all())).toBe(true)
    expect(await internalInvoke('file_there', { path: root }, all())).toBe(true)
    expect(await internalInvoke('root_there', { path: root }, all())).toBe(true)
    const known = await internalInvoke('root_identity', { path: root }, all())
    expect(known).toBeTypeOf('string')
    expect(await internalInvoke('root_identity', { path: root }, all())).toBe(known)
    expect(await internalInvoke('root_identity', { path: `${root}\\Work` }, all())).toBeNull()
    expect(await internalInvoke('root_there', { path: `${root}\\Work\\Plan.md` }, all())).toBe(false)
    expect(await internalInvoke('file_there', { path: `${root}\\Gone.md` }, all())).toBe(false)
    const plan = `${root}\\Work\\Plan.md`
    expect(forInternal('held_at', { path: plan })).toBe(true)
    expect(await internalInvoke('held_at', { path: plan }, all())).toEqual({ root, written: root, path: plan })
    expect(await internalInvoke('held_at', { path: `${root}\\Work` }, all())).toBeNull()
    expect(await internalInvoke('held_at', { path: `${root}\\Gone.md` }, all())).toBeNull()
    await expect(internalInvoke('read_tree', { root: `${root}\\Nope` }, all())).rejects.toThrow('not a folder')
    expect(crate.calls).toEqual([])
  })
  test('Recently deleted lists both, and each item is put back by whoever holds it', async () => {
    const { internalInvoke } = await import('./route')
    const { folder, root } = await mounted()
    const all = () => [{ root, web: WEB, folder }]
    await internalInvoke('write_note', { path: `${root}\\Plan.md`, content: 'x' }, all())
    const item = await internalInvoke<{ id: string; from: string }>(
      'trash_item',
      { path: `${root}\\Plan.md`, kind: 'note' },
      all(),
    )
    expect(item.from).toBe(`${root}\\Plan.md`)
    const listed = await internalInvoke<{ id: string; from: string }[]>('list_trash', {}, all())
    expect(listed.map((one) => [one.id, one.from])).toEqual([
      [item.id, `${root}\\Plan.md`],
      ['disk-1', '/d/Old.md'],
    ])
    expect(await internalInvoke('restore_trash', { id: item.id }, all())).toBe(`${root}\\Plan.md`)
    await internalInvoke('restore_trash', { id: 'disk-1' }, all())
    expect(crate.calls.map((one) => one.command)).toContain('restore_trash')
  })
  test('a shell in a kept space starts in its working folder, and nothing else reaches the disk', async () => {
    const { internalInvoke } = await import('./route')
    const { forInternal } = await import('./roots')
    const { folder, root } = await mounted()
    const all = () => [{ root, web: WEB, folder }]
    expect(forInternal('pty_spawn', { folder: `${root}\\Work` })).toBe(true)
    expect(forInternal('pty_spawn', { folder: 'C:\\Users\\me' })).toBe(false)
    await internalInvoke('pty_spawn', { id: 't1', folder: `${root}\\Work` }, all())
    expect(crate.calls).toEqual([
      {
        command: 'pty_spawn',
        args: { id: 't1', folder: 'C:\\Users\\me\\Orden\\.orden\\.work\\Plans\\Work' },
      },
    ])
    expect(await internalInvoke('same_pdf', { from: '/tmp/Paper.pdf', space: root }, all())).toBeNull()
    expect(crate.calls).toHaveLength(1)
  })
})

const MED: readonly [string, string | null][] = [
  ['Med', null],
  ['Med/Cells', null],
  ['Med/Cells/Cells.md', 'cells'],
  ['Med/Cells/Empty', null],
  ['Med/Cells/cat.png', '\u0001\u0002'],
  ['Med/Genetics', null],
  ['Med/Genetics/Genetics.md', 'DMD'],
  ['Med/Paper.pdf', '\u0003\u0004'],
  ['Med/Paper.pdf.highlights.json', '[1]'],
  ['Med/Svenska.md', 'hej'],
]
const bytesOf = (text: string) => new TextEncoder().encode(text)
const textOf = (bytes: Uint8Array) => new TextDecoder().decode(bytes)
interface Side {
  root: string
  folder: InternalFolder | null
}
async function kept(root: string, web: string): Promise<Side> {
  return { root, folder: (await mounted(root, web)).folder }
}
async function seeded(side: Side, top: string) {
  for (const [rest, text] of MED) {
    const path = `${side.root}/${top}${rest.slice(3)}`
    if (!side.folder) diskPut(path, text === null ? null : bytesOf(text))
    else if (text === null) await webInvoke('create_folder', { path: webOf(side, path) })
    else await webInvoke('write_bytes', { path: webOf(side, path), bytes: bytesOf(text) })
  }
}
const webOf = (side: Side, path: string) => path.replace(side.root, mountWebs.get(side.root) ?? side.root)
const mountWebs = new Map<string, string>()
async function held(side: Side, top: string): Promise<[string, string | null][]> {
  if (!side.folder) {
    return [...crate.disk.entries()]
      .filter(([path]) => under(path, `${side.root}/${top}`))
      .map(([path, bytes]): [string, string | null] => [path.slice(side.root.length + 1), bytes && textOf(bytes)])
      .sort(([a], [b]) => (a < b ? -1 : 1))
  }
  const out: [string, string | null][] = []
  for (const { path, entry } of await side.folder.list()) {
    if (!under(path, top)) continue
    const bytes = entry.key ? await side.folder.read(path) : null
    out.push([path, bytes && textOf(bytes)])
  }
  return out.sort(([a], [b]) => (a < b ? -1 : 1))
}
const routed = () => import('./route')
const renamed = (top: string) => MED.map(([rest, text]): [string, string | null] => [`${top}${rest.slice(3)}`, text])
describe.each([
  {
    way: 'within one kept space',
    sides: async () => {
      const one = await kept('/k/Plans', WEB)
      return [one, one] as const
    },
  },
  {
    way: 'from one kept space into another',
    sides: async () => [await kept('/k/Plans', WEB), await kept('/k/School', '/internal-u')] as const,
  },
  {
    way: 'from a kept space onto the disk',
    sides: async () => [await kept('/k/Plans', WEB), { root: DISK, folder: null }] as const,
  },
  {
    way: 'from the disk into a kept space',
    sides: async () => [{ root: DISK, folder: null }, await kept('/k/Plans', WEB)] as const,
  },
])('a folder of folders moved $way', ({ sides }) => {
  test('arrives whole, every word and byte, and leaves nothing behind to move again', async () => {
    mountWebs.set('/k/Plans', WEB).set('/k/School', '/internal-u')
    const { internalInvoke } = await routed()
    const [from, to] = await sides()
    await seeded(from, 'Med')
    await internalInvoke('rename_note', { from: `${from.root}/Med`, to: `${to.root}/Moved` })
    expect(await held(from, 'Med')).toEqual([])
    expect(await held(to, 'Moved')).toEqual(renamed('Moved'))
    await seeded(from, 'Med')
    await internalInvoke('rename_note', { from: `${from.root}/Med`, to: `${to.root}/Moved 2` })
    expect(await held(from, 'Med')).toEqual([])
    expect(await held(to, 'Moved 2')).toEqual(renamed('Moved 2'))
  })
})
test('a note moved onto the disk never writes over a file that lands at its name, and stays where it was', async () => {
  const { folder } = await mounted('/k/Plans', WEB)
  const { internalInvoke } = await routed()
  await webInvoke('write_note', { path: `${WEB}/Plan.md`, content: 'mine' })
  crate.lands = (path) => diskPut(path, bytesOf('theirs'))
  try {
    await expect(internalInvoke('rename_note', { from: '/k/Plans/Plan.md', to: `${DISK}/Plan.md` })).rejects.toThrow(
      'something already lives there',
    )
  } finally {
    crate.lands = null
  }
  expect(textOf(crate.disk.get(`${DISK}/Plan.md`) ?? new Uint8Array())).toBe('theirs')
  expect(await folder.at('Plan.md')).not.toBeNull()
})
test('a note written to while it is moved out of a kept space, or into one, stays with its new words, the copy with the old', async () => {
  const { folder } = await mounted('/k/Plans', WEB)
  const { internalInvoke } = await routed()
  await webInvoke('write_note', { path: `${WEB}/Plan.md`, content: 'old' })
  crate.lands = () => webInvoke('write_note', { path: `${WEB}/Plan.md`, content: 'new' })
  await internalInvoke('rename_note', { from: '/k/Plans/Plan.md', to: `${DISK}/Plan.md` })
  expect(textOf(crate.disk.get(`${DISK}/Plan.md`) ?? new Uint8Array())).toBe('old')
  expect(await folder.readText('Plan.md')).toBe('new')
  const deaf = folder.heard(() => diskPut(`${DISK}/Plan.md`, bytesOf('new')))
  await internalInvoke('rename_note', { from: `${DISK}/Plan.md`, to: '/k/Plans/Back.md' })
  deaf()
  expect(textOf(crate.disk.get(`${DISK}/Plan.md`) ?? new Uint8Array())).toBe('new')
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
  })
  mountRows(KEPT, internalRows(folder, KEPT))
})
let count = 0
const fresh = (root: string) => `${root}/Note ${String((count += 1))}.md`
const write = (path: string, content: string) => webInvoke('write_note', { path, content })
async function token(path: string): Promise<string> {
  const read = await webInvoke<{ token?: string }>('look_note', { path })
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
const writes = (name: string) => name === 'note' || name === 'bytes'
const ROOTS = { 'the browser store': '/Notes', 'a space Orden keeps': KEPT }
describe.each(Object.entries(ROOTS))('in %s, a was holds the cases of the desktop contract', (_, root) => {
  describe.each(Object.entries(ACTS))('%s', (name, asked) => {
    test('lands over the file that was read', async () => {
      const path = fresh(root)
      await write(path, 'words')
      expect(await act(asked, path, { token: await token(path) })).toEqual(landed(name))
      expect(await words(path)).toBe(asked[2])
    })
    test('over a file changed in place, or with no token, or saying none was there, answers changed and leaves it', async () => {
      const path = fresh(root)
      await write(path, 'words')
      const was = await token(path)
      await write(path, 'wordz')
      for (const one of [{ token: was }, {}, { token: null }, 'none']) {
        expect(await act(asked, path, one)).toBe('changed')
      }
      expect(await words(path)).toBe('wordz')
      expect((await webInvoke<{ from: string }[]>('list_trash')).map((one) => one.from)).not.toContain(path)
    })
    test('with no file identity, the same bytes put there again are the file that was read', async () => {
      const path = fresh(root)
      await write(path, 'words')
      const was = await token(path)
      await webInvoke('delete_note', { path })
      await write(path, 'words')
      expect(await act(asked, path, { token: was })).toEqual(landed(name))
    })
    test('over a file gone since the read, or with no token where nothing is, answers changed and makes nothing', async () => {
      const path = fresh(root)
      await write(path, 'words')
      const was = await token(path)
      await webInvoke('delete_note', { path })
      expect(await act(asked, path, { token: was })).toBe('changed')
      expect(await act(asked, path, {})).toBe('changed')
      expect(await words(path)).toBeNull()
    })
    test('saying none was there makes the file where nothing is, and fails as today where a delete finds nothing', async () => {
      const path = fresh(root)
      if (writes(name)) {
        expect(await act(asked, path, 'none')).toBeNull()
        expect(await words(path)).toBe('mine')
      } else {
        await expect(act(asked, path, 'none')).rejects.toThrow()
      }
    })
    test('compares in the same step that acts: a write landing after the compare is kept', async () => {
      const path = fresh(root)
      await write(path, 'words')
      const was = await token(path)
      hashing.next = () => write(path, 'theirs')
      expect(await act(asked, path, { token: was })).toBe('changed')
      expect(await words(path)).toBe('theirs')
    })
    test('over a file deleted after the compare answers changed and makes nothing', async () => {
      const path = fresh(root)
      await write(path, 'words')
      const was = await token(path)
      hashing.next = () => webInvoke('delete_note', { path })
      expect(await act(asked, path, { token: was })).toBe('changed')
      expect(await words(path)).toBeNull()
    })
    test('over a file renamed after the compare answers changed and leaves the moved file', async () => {
      const path = fresh(root)
      const to = `${path}.moved.md`
      await write(path, 'words')
      const was = await token(path)
      hashing.next = () => webInvoke('rename_note', { from: path, to })
      expect(await act(asked, path, { token: was })).toBe('changed')
      expect(await words(path)).toBeNull()
      expect(await words(to)).toBe('words')
    })
    test('saying none was there over a folder holding a note answers changed and keeps the folder', async () => {
      const folder = `${root}/Held ${String((count += 1))}`
      await write(`${folder}/in.md`, 'inside')
      expect(await act(asked, folder, 'none')).toBe('changed')
      expect(await words(folder)).not.toBe('mine')
      expect(await words(`${folder}/in.md`)).toBe('inside')
    })
    test('a was of null or none at all acts as it always did', async () => {
      for (const was of [null, undefined]) {
        const path = fresh(root)
        await write(path, 'words')
        expect(await act(asked, path, was)).toEqual(landed(name))
        expect(await words(path)).toBe(asked[2])
      }
    })
    test('a was that is not understood is an error and changes nothing', async () => {
      const path = fresh(root)
      await write(path, 'words')
      for (const was of ['nothing', { token: 5 }, 5]) await expect(act(asked, path, was)).rejects.toThrow()
      expect(await words(path)).toBe('words')
    })
  })
  test('saying none was there never makes a folder', async () => {
    const folder = `${root}/Trip ${String((count += 1))}`
    for (const asked of [ACTS.note, ACTS.bytes]) {
      if (asked) await expect(act(asked, `${folder}/c.md`, 'none')).rejects.toThrow()
    }
    expect(await webInvoke('path_exists', { path: folder })).toBe(false)
  })
  test('a new file with its own name refuses a was', async () => {
    const path = fresh(root)
    for (const command of ['write_note', 'write_bytes']) {
      const args = { path, fresh: path, content: 'new', bytes: new Uint8Array([1]), was: 'none' }
      await expect(webInvoke(command, args)).rejects.toThrow()
    }
    expect(await words(path)).toBeNull()
  })
})
describe('in the browser store, a was', () => {
  test('over a file read as not words sets it aside in the bin before the write lands', async () => {
    const path = fresh('/Notes')
    await webInvoke('write_bytes', { path, bytes: new Uint8Array([0xff, 0xfe, 0x78]) })
    const read = await webInvoke<{ kind: string; token?: string }>('look_note', { path })
    expect(read).toEqual({ kind: 'unread', token: expect.any(String) })
    expect(await webInvoke('write_note', { path, content: 'mine', was: { token: read.token } })).toBeNull()
    expect(await words(path)).toBe('mine')
    const binned = await webInvoke<{ from: string }[]>('list_trash')
    expect(binned.map((one) => one.from)).toContain(path)
  })
  test('over a file read as not words and deleted after the compare answers changed and makes nothing', async () => {
    const path = fresh('/Notes')
    await webInvoke('write_bytes', { path, bytes: new Uint8Array([0xff, 0xfe, 0x78]) })
    const was = await token(path)
    hashing.next = () => webInvoke('delete_note', { path })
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
  test('carries the token the desktop gives a file with no identity: a hash of nothing and one of every byte', async () => {
    const path = fresh('/Notes')
    await write(path, 'words')
    const nothing = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'
    const words = 'dba36bffa5cab0f922d087a3aeb179f9d4e745df40b323e1b1471402848c8a3e'
    expect(await token(path)).toBe(`${nothing}.${words}`)
  })
})
