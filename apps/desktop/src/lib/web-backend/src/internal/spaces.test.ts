import { providePort } from '@orden/contracts'
import 'fake-indexeddb/auto'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../../test/disk'
import { brokeAsMeant } from '../../../../../test/invariants'

vi.hoisted(() => vi.stubGlobal('window', { __TAURI_INTERNALS__: {} }))
const disk = vi.hoisted(() => {
  const files = new Map<string, string | Uint8Array>()
  const dirs = new Set<string>(['/spaces'])
  const parentOf = (path: string) => path.slice(0, path.lastIndexOf('/')) || '/'
  const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1)
  const under = (root: string, path: string) => path === root || path.startsWith(`${root}/`)
  const mkdirs = (path: string) => {
    for (let at = path; at && at !== '/'; at = parentOf(at)) {
      if (files.has(at)) throw new Error(`${at} is a file`)
      dirs.add(at)
    }
  }
  const moveAll = (from: string, to: string) => {
    for (const held of [files, dirs] as (Map<string, unknown> | Set<string>)[]) {
      const keys = [...held.keys()].filter((one) => under(from, one))
      for (const one of keys) {
        const value = held instanceof Map ? held.get(one) : undefined
        held.delete(one)
        if (held instanceof Map) held.set(`${to}${one.slice(from.length)}`, value)
        else held.add(`${to}${one.slice(from.length)}`)
      }
    }
  }
  let trashed = 0
  const rehomed: string[] = []
  const trash: { id: string; kind: string; name: string; from: string; trashedAt: number }[] = []
  interface Node {
    name: string
    path: string
    is_dir: boolean
    children: Node[]
  }
  const tree = (root: string, hidden: boolean): Node => ({
    name: nameOf(root),
    path: root,
    is_dir: true,
    children: [...new Set([...files.keys(), ...dirs])]
      .filter((one) => parentOf(one) === root && (hidden || !nameOf(one).startsWith('.')))
      .sort()
      .map((one) =>
        dirs.has(one) ? tree(one, hidden) : { name: nameOf(one), path: one, is_dir: false, children: [] },
      ),
  })
  const crate = (command: string, args: Record<string, unknown>): unknown => {
    const path = args.path as string
    switch (command) {
      case 'spaces_root':
        return '/spaces'
      case 'list_spaces':
        return [...dirs]
          .filter((one) => parentOf(one) === '/spaces' && !nameOf(one).startsWith('.'))
          .sort()
          .map((one) => ({ name: nameOf(one), path: one }))
      case 'create_space':
        mkdirs(`/spaces/${String(args.name)}`)
        return { name: args.name, path: `/spaces/${String(args.name)}` }
      case 'read_tree': {
        const root = args.root as string
        if (!dirs.has(root)) throw new Error(`${root} is not a folder`)
        return tree(root, (args.options as { showHidden?: boolean } | undefined)?.showHidden === true)
      }
      case 'write_note':
        mkdirs(parentOf(path))
        files.set(path, args.content as string)
        return undefined
      case 'write_bytes': {
        mkdirs(parentOf(path))
        files.set(
          path,
          args.bytes instanceof Uint8Array
            ? args.bytes
            : Uint8Array.from(atob(args.base64 as string), (one) => one.charCodeAt(0)),
        )
        return undefined
      }
      case 'read_note': {
        const held = files.get(path)
        if (held === undefined) throw new Error('no such note')
        return typeof held === 'string' ? held : new TextDecoder('utf-8', { fatal: true }).decode(held)
      }
      case 'look_note': {
        const held = files.get(path)
        if (held === undefined) return { kind: 'gone' }
        try {
          return { kind: 'text', text: crate('read_note', args), token: 'looked' }
        } catch {
          return { kind: 'unread', token: 'looked' }
        }
      }
      case 'read_file': {
        const held = files.get(path)
        if (held === undefined) throw new Error('no such file')
        return (typeof held === 'string' ? new TextEncoder().encode(held) : held).slice().buffer
      }
      case 'copy_path': {
        const from = args.from as string
        const to = args.to as string
        if (files.has(to) || dirs.has(to)) throw new Error('something already lives there')
        mkdirs(parentOf(to))
        for (const one of [...dirs]) if (under(from, one)) dirs.add(`${to}${one.slice(from.length)}`)
        for (const [one, held] of [...files]) {
          if (under(from, one)) files.set(`${to}${one.slice(from.length)}`, held)
        }
        return undefined
      }
      case 'rehome_snapshots':
        rehomed.push(`${String(args.from)} -> ${String(args.to)}`)
        return 1
      case 'root_identity':
        return dirs.has(path) ? 'disk' : null
      case 'path_taken':
      case 'file_there':
        return files.has(path) || dirs.has(path)
      case 'file_stamp': {
        const held = files.get(path)
        return held === undefined ? null : { modified: 1, len: held.length }
      }
      case 'delete_note':
        if (!files.delete(path)) throw new Error('nothing to delete')
        return undefined
      case 'create_folder':
        mkdirs(path)
        return undefined
      case 'remove_empty_folder':
        if ([...files.keys(), ...dirs].some((one) => one.startsWith(`${path}/`))) {
          throw new Error('the folder is not empty')
        }
        dirs.delete(path)
        return undefined
      case 'delete_folder':
        for (const one of [...files.keys()]) if (under(path, one)) files.delete(one)
        for (const one of [...dirs]) if (under(path, one)) dirs.delete(one)
        return undefined
      case 'rename_note':
        moveAll(args.from as string, args.to as string)
        return undefined
      case 'trash_item': {
        const id = `t${String((trashed += 1))}`
        moveAll(path, `/spaces/.trash/${id}`)
        const entry = {
          id,
          kind: args.kind as string,
          name: nameOf(path),
          from: path,
          trashedAt: 1,
        }
        trash.push(entry)
        return entry
      }
      case 'list_trash':
        return [...trash]
      case 'restore_trash': {
        const at = trash.findIndex((one) => one.id === args.id)
        const [entry] = trash.splice(at, 1)
        if (!entry) throw new Error('nothing to restore')
        moveAll(`/spaces/.trash/${entry.id}`, entry.from)
        return entry.from
      }
      default:
        throw new Error(`the memory crate has no ${command}`)
    }
  }
  return {
    files,
    dirs,
    rehomed,
    trash,
    crate,
  }
})
vi.mock('../../../crate/src/native', () => ({
  invoke: (command: string, args: Record<string, unknown> = {}) => {
    try {
      return Promise.resolve(disk.crate(command, args))
    } catch (error) {
      return Promise.reject(error instanceof Error ? error : new Error(String(error)))
    }
  },
}))
const dialogs = vi.hoisted(() => ({ opened: 0 }))
vi.mock('@tauri-apps/plugin-dialog', () => ({
  open: () => {
    dialogs.opened += 1
    return Promise.resolve('/shown')
  },
}))
const said = new Map<string, string>()
vi.stubGlobal('localStorage', memoryStorage(said))
const { internalInvoke } = await import('./route')
providePort('backend.internal', { invoke: internalInvoke })
const call = <T>(command: string, args: Record<string, unknown> = {}) => internalInvoke<T>(command, args)
function workspace(...roots: string[]) {
  const said: string[] = []
  const ws = {
    spaces: roots.map((root, at) => ({
      id: `s${String(at)}`,
      name: root.split('/').pop() ?? '',
      root,
    })),
    changeSpaces(make: (all: { id: string; name: string; root: string }[]) => typeof all) {
      ws.spaces = make(ws.spaces)
    },
    held: [] as string[],
    during: null as (() => void) | null,
    fileMoved: (from: string, to: string, kind: 'space') => {
      said.push(`${kind} ${from} -> ${to}`)
      return Promise.resolve()
    },
    async holdingUnder(path: string, run: () => Promise<void>) {
      ws.held.push(path)
      ws.during?.()
      await run()
    },
    loadTree: () => Promise.resolve(),
    persist: () => undefined,
    deleted: [] as string[],
    deleteSpace(id: string) {
      ws.deleted.push(id)
      ws.spaces = ws.spaces.filter((one) => one.id !== id)
      return Promise.resolve()
    },
  }
  return { ws, said }
}
async function tapped<T>(
  before: (command: string, args: Record<string, unknown>) => unknown,
  run: () => Promise<T>,
): Promise<T> {
  const write = disk.crate
  disk.crate = (command, args) => write(command, (before(command, args) as typeof args | undefined) ?? args)
  try {
    return await run()
  } finally {
    disk.crate = write
  }
}
const read = (path: string) => call('read_note', { path })
const convertAll = async (ws: ReturnType<typeof workspace>['ws']) => (await import('./convert')).convertAll(ws)
const put = (path: string, content: string) => call('write_note', { path, content })
afterEach(async () => {
  for (const space of await call<{ path: string }[]>('list_spaces')) {
    if (space.path.includes('/.orden/')) await call('delete_space', { path: space.path })
  }
  disk.files.clear()
  for (const one of [...disk.dirs]) if (one !== '/spaces') disk.dirs.delete(one)
  disk.rehomed.length = 0
  disk.trash.length = 0
  said.clear()
})
describe('a new space', () => {
  test("is a folder of Orden's own, listed beside the crate's, its root a file nothing goes under", async () => {
    disk.dirs.add('/spaces/Disk')
    const made = await call<{ name: string; path: string }>('create_space', { name: 'Plans' })
    expect(made).toEqual({ name: 'Plans', path: '/spaces/.orden/Plans/Plans' })
    expect(await call('list_spaces')).toEqual([
      { name: 'Disk', path: '/spaces/Disk' },
      { name: 'Plans', path: '/spaces/.orden/Plans/Plans' },
    ])
    await put(`${made.path}/Work/Plan.md`, 'ship it')
    expect(await read(`${made.path}/Work/Plan.md`)).toBe('ship it')
    const stored = [...disk.files.keys()].filter((one) => one.includes('/.entries/'))
    expect(stored).toHaveLength(1)
    expect(disk.crate('read_note', { path: stored[0] })).toBe('ship it')
    expect(() => disk.crate('write_note', { path: `${made.path}/Lost.md`, content: 'x' })).toThrow('is a file')
    expect(await call('create_space', { name: 'Disk' })).toEqual({
      name: 'Disk 2',
      path: '/spaces/.orden/Disk 2/Disk 2',
    })
  })
  test('is kept by Orden whatever this device has stored, and never a folder of the crate', async () => {
    const asked: string[] = []
    const noted = (command: string) => void asked.push(command)
    await tapped(noted, async () => {
      for (const stored of [null, 'off', 'on', 'no']) {
        if (stored === null) localStorage.removeItem('orden:keep-spaces')
        else localStorage.setItem('orden:keep-spaces', stored)
        const name = `Plain ${String(stored)}`
        expect(await call('create_space', { name })).toEqual({
          name,
          path: `/spaces/.orden/${name}/${name}`,
        })
      }
    })
    expect(asked).not.toContain('create_space')
    expect([...disk.dirs].filter((one) => one.split('/').length === 3)).toEqual(['/spaces/.orden'])
  })
  test('is found where an earlier session left it, and renamed with nothing in it moving', async () => {
    const folder = '/spaces/.orden/Plans'
    disk.dirs.add('/spaces/.orden')
    disk.dirs.add(folder)
    disk.files.set(`${folder}/.entries/k1.md`, 'ship it')
    const entry = { key: 'k1.md', made: 1, modified: 1, size: 7 }
    disk.files.set(
      `${folder}/.index.0.json`,
      JSON.stringify({ index: 1, gen: 1, paths: { 'Plan.md': entry }, trash: [] }),
    )
    expect(await call('list_spaces')).toEqual([{ name: 'Plans', path: `${folder}/Plans` }])
    expect(disk.files.has(`${folder}/Plans`)).toBe(true)
    expect(await read(`${folder}/Plans/Plan.md`)).toBe('ship it')
    const renamed = await call<{ path: string }>('rename_space', {
      from: `${folder}/Plans`,
      name: 'Goals',
    })
    expect(renamed.path).toBe('/spaces/.orden/Goals/Goals')
    expect(await read(`${renamed.path}/Plan.md`)).toBe('ship it')
    expect(disk.files.get('/spaces/.orden/Goals/.entries/k1.md')).toBe('ship it')
    expect(disk.files.has('/spaces/.orden/Goals/Plans')).toBe(false)
    expect(await call('list_spaces')).toEqual([{ name: 'Goals', path: renamed.path }])
  })
  test('renamed while a save is on its way, takes the save along and leaves nothing under the old name', async () => {
    const made = await call<{ path: string }>('create_space', { name: 'Plans' })
    await put(`${made.path}/Plan.md`, 'one')
    const write = disk.crate
    let release = (): void => undefined
    const held = new Promise<void>((done) => (release = done))
    disk.crate = (command, args) => {
      if (command === 'write_note' && String(args.path).includes('/.entries/')) {
        disk.crate = write
        return held.then(() => write(command, args))
      }
      return write(command, args)
    }
    try {
      const saving = call('write_note', { path: `${made.path}/Plan.md`, content: 'two' })
      const renaming = call<{ path: string }>('rename_space', { from: made.path, name: 'Goals' })
      for (let turn = 0; turn < 50 && !disk.dirs.has('/spaces/.orden/Goals'); turn += 1) {
        await new Promise((later) => setTimeout(later, 0))
      }
      release()
      await saving
      const renamed = await renaming
      expect(await read(`${renamed.path}/Plan.md`)).toBe('two')
    } finally {
      disk.crate = write
    }
    const left = [...disk.files.keys(), ...disk.dirs].filter((one) => one.startsWith('/spaces/.orden/Plans'))
    expect(left).toEqual([])
  })
  test('goes to Recently deleted whole and comes back from it', async () => {
    const made = await call<{ path: string }>('create_space', { name: 'Plans' })
    await put(`${made.path}/Plan.md`, 'ship it')
    const item = await call<{ id: string; kind: string }>('trash_item', {
      path: made.path,
      kind: 'space',
    })
    expect(item.kind).toBe('space')
    expect(await call('list_spaces')).toEqual([])
    await call('restore_trash', { id: item.id })
    expect(await call('list_spaces')).toEqual([{ name: 'Plans', path: made.path }])
    expect(await read(`${made.path}/Plan.md`)).toBe('ship it')
  })
  test('is not binned by one who says what it read: a space is no file that was read, as on the desktop', async () => {
    const made = await call<{ path: string }>('create_space', { name: 'Plans' })
    await put(`${made.path}/Plan.md`, 'ship it')
    for (const was of ['none', { token: 'x' }, {}]) {
      expect(await call('trash_item', { path: made.path, kind: 'space', was })).toBe('changed')
    }
    expect(await call('list_spaces')).toEqual([{ name: 'Plans', path: made.path }])
    expect(await read(`${made.path}/Plan.md`)).toBe('ship it')
  })
  test('takes a note in from a folder, and gives one back, bytes and all', async () => {
    disk.dirs.add('/spaces/Disk')
    disk.files.set('/spaces/Disk/Paper.pdf', new Uint8Array([1, 2, 3]))
    disk.files.set('/spaces/Disk/Paper.pdf.highlights.json', '[]')
    disk.files.set('/spaces/Disk/Work/Plan.md', 'ship it')
    disk.dirs.add('/spaces/Disk/Work')
    const made = await call<{ path: string }>('create_space', { name: 'Plans' })
    await call('rename_note', { from: '/spaces/Disk/Paper.pdf', to: `${made.path}/Paper.pdf` })
    await call('rename_note', { from: '/spaces/Disk/Work', to: `${made.path}/Work` })
    expect(disk.files.has('/spaces/Disk/Paper.pdf')).toBe(false)
    expect(disk.files.has('/spaces/Disk/Paper.pdf.highlights.json')).toBe(false)
    expect(disk.dirs.has('/spaces/Disk/Work')).toBe(false)
    expect(await call('read_highlights', { path: `${made.path}/Paper.pdf` })).toBe('[]')
    expect(await read(`${made.path}/Work/Plan.md`)).toBe('ship it')
    expect(new Uint8Array(await call<ArrayBuffer>('read_file', { path: `${made.path}/Paper.pdf` }))).toEqual(
      new Uint8Array([1, 2, 3]),
    )
    await call('rename_note', { from: `${made.path}/Work`, to: '/spaces/Disk/Back' })
    expect(disk.files.get('/spaces/Disk/Back/Plan.md')).toEqual(new TextEncoder().encode('ship it'))
    expect(await call('path_exists', { path: `${made.path}/Work` })).toBe(false)
    const other = await call<{ path: string }>('create_space', { name: 'Other' })
    await call('rename_note', { from: `${made.path}/Paper.pdf`, to: `${other.path}/Paper.pdf` })
    expect(await call('read_highlights', { path: `${other.path}/Paper.pdf` })).toBe('[]')
    expect(await call('path_exists', { path: `${made.path}/Paper.pdf` })).toBe(false)
  })
})
describe('a note carried in from a folder', () => {
  test('in a folder deeper than the listing reaches leaves what it could not carry where it was', async () => {
    disk.dirs.add('/spaces/Disk')
    disk.dirs.add('/spaces/Disk/Work')
    disk.dirs.add('/spaces/Disk/Work/Deep')
    disk.files.set('/spaces/Disk/Work/Plan.md', 'ship it')
    disk.files.set('/spaces/Disk/Work/Deep/Far.md', 'far down')
    const made = await call<{ path: string }>('create_space', { name: 'Plans' })
    const write = disk.crate
    disk.crate = (command, args) => {
      const listed = write(command, args) as { children?: { path: string; children?: unknown[] }[] }
      if (command !== 'read_tree') return listed
      for (const child of listed.children ?? []) child.children = []
      return listed
    }
    try {
      await call('rename_note', { from: '/spaces/Disk/Work', to: `${made.path}/Work` })
    } finally {
      disk.crate = write
    }
    expect(await read(`${made.path}/Work/Plan.md`)).toBe('ship it')
    expect(disk.files.has('/spaces/Disk/Work/Plan.md')).toBe(false)
    expect(disk.files.get('/spaces/Disk/Work/Deep/Far.md')).toBe('far down')
  })
  test('that is not UTF-8 text goes byte for byte, reads as there but unread, and is set aside before words land on it', async () => {
    const latin = new Uint8Array([0x43, 0x61, 0x66, 0xe9])
    disk.dirs.add('/spaces/Disk')
    disk.files.set('/spaces/Disk/Old.md', latin)
    const made = await call<{ path: string }>('create_space', { name: 'Plans' })
    const path = `${made.path}/Old.md`
    await call('rename_note', { from: '/spaces/Disk/Old.md', to: path })
    expect(new Uint8Array(await call<ArrayBuffer>('read_file', { path }))).toEqual(latin)
    expect(await call('look_note', { path })).toEqual({ kind: 'unread', token: expect.any(String) })
    await put(path, 'words')
    const [binned] = await call<{ id: string; from: string }[]>('list_trash')
    expect(binned?.from).toBe(path)
    const back = await call<string>('restore_trash', { id: binned?.id })
    expect(new Uint8Array(await call<ArrayBuffer>('read_file', { path: back }))).toEqual(latin)
  })
  test('is refused where a note of the same name, spelled another way, already lives', async () => {
    const nfc = 'Caf\u00e9.md'
    const nfd = 'Cafe\u0301.md'
    disk.dirs.add('/spaces/Disk')
    disk.files.set(`/spaces/Disk/${nfd}`, 'from the folder')
    const made = await call<{ path: string }>('create_space', { name: 'Plans' })
    await put(`${made.path}/${nfc}`, 'kept here')
    await expect(call('rename_note', { from: `/spaces/Disk/${nfd}`, to: `${made.path}/${nfd}` })).rejects.toThrow(
      'something already lives there',
    )
    await expect(call('copy_path', { from: `/spaces/Disk/${nfd}`, to: `${made.path}/${nfd}` })).rejects.toThrow(
      'something already lives there',
    )
    expect(await read(`${made.path}/${nfc}`)).toBe('kept here')
    expect(disk.files.get(`/spaces/Disk/${nfd}`)).toBe('from the folder')
  })
})
describe('a space that is a folder', () => {
  async function twinned(edit: (kept: string, twin: string) => Promise<unknown>) {
    const { convertAll, retireTwins } = await import('./convert')
    disk.dirs.add('/spaces/Notes')
    disk.files.set('/spaces/Notes/Plan.md', 'ship it')
    const { ws } = workspace('/spaces/Notes')
    await convertAll(ws)
    disk.files.set('/spaces/.orden/Notes/.from', '/old/home/Notes')
    ws.spaces.push({ id: 's1', name: 'Notes', root: '/spaces/Notes' })
    await convertAll(ws)
    const twin = ws.spaces.find((one) => one.id === 's1')?.root ?? ''
    expect(twin).toBe('/spaces/.orden/Notes 2/Notes 2')
    disk.files.set('/spaces/.orden/Notes/.from', '/spaces/Notes')
    await edit('/spaces/.orden/Notes/Notes', twin)
    await retireTwins(ws)
    return ws
  }
  test('made twice from one folder after its home moved, the copy that adds nothing goes to the trash', async () => {
    const ws = await twinned(() => Promise.resolve())
    expect(ws.deleted).toEqual(['s1'])
    expect(ws.spaces.map((one) => one.root)).toEqual(['/spaces/.orden/Notes/Notes'])
  })
  test('made twice, the first one changed since, still only the bare copy goes', async () => {
    const ws = await twinned((kept) => put(`${kept}/Plan.md`, 'ship it today'))
    expect(ws.deleted).toEqual(['s1'])
  })
  test('made twice, and the copy written in since, both stay', async () => {
    const ws = await twinned((_, twin) => put(`${twin}/Later.md`, 'read the letter'))
    expect(ws.deleted).toEqual([])
    expect(ws.spaces).toHaveLength(2)
  })
  test('stays a folder when it shows nothing any more at the second look, as a drive that went does', async () => {
    disk.dirs.add('/spaces/Notes')
    disk.files.set('/spaces/Notes/Plan.md', 'ship it')
    const { ws, said } = workspace('/spaces/Notes')
    const whole = disk.crate
    ws.during = () => {
      disk.files.delete('/spaces/Notes/Plan.md')
      disk.crate = (command, args) => (command === 'root_identity' ? 'mount point' : whole(command, args))
    }
    try {
      await convertAll(ws)
      expect(said).toEqual([])
      expect(ws.spaces[0]?.root).toBe('/spaces/Notes')
      ws.during = () => undefined
      disk.dirs.add('/spaces/Notes/Work')
      const asked: string[] = []
      disk.crate = (command, args) => {
        asked.push(command)
        return whole(command, args)
      }
      await convertAll(ws)
      expect(asked, 'nothing is made for a folder that shows no file').not.toContain('copy_path')
      expect(ws.spaces[0]?.root).toBe('/spaces/Notes')
    } finally {
      disk.crate = whole
    }
  })
  test('has notes that read the same before and after it is moved, the addresses of their pictures too', async () => {
    const { readText } = await import('../../../platform/src/api')
    const hash = 'c3'.repeat(32)
    disk.dirs.add('/spaces/Notes')
    disk.files.set('/spaces/Notes/Plan.md', `![tram](assets/${hash}.png)\n`)
    const words = `![tram](https://orden.so/i/${hash}.png)\n`
    expect(await readText('/spaces/Notes/Plan.md')).toBe(words)
    const { ws } = workspace('/spaces/Notes')
    await convertAll(ws)
    expect(ws.spaces[0]?.root).toBe('/spaces/.orden/Notes/Notes')
    expect(await readText('/spaces/.orden/Notes/Notes/Plan.md')).toBe(words)
  })
  test('has a note deleted from it between the two looks left out of the copy', async () => {
    disk.dirs.add('/spaces/Notes')
    disk.files.set('/spaces/Notes/Plan.md', 'ship it')
    disk.files.set('/spaces/Notes/Old.md', 'old')
    const { ws } = workspace('/spaces/Notes')
    ws.during = () => disk.files.delete('/spaces/Notes/Old.md')
    await convertAll(ws)
    const root = '/spaces/.orden/Notes/Notes'
    expect(ws.spaces[0]?.root).toBe(root)
    expect(await call('path_exists', { path: `${root}/Plan.md` })).toBe(true)
    expect(await call('path_exists', { path: `${root}/Old.md` })).toBe(false)
  })
  test('is copied whole, checked, and moved to its new root; the folder stays as it was', async () => {
    const { convertAll } = await import('./convert')
    disk.dirs.add('/spaces/Notes')
    disk.dirs.add('/spaces/Notes/Work')
    disk.dirs.add('/spaces/Notes/Empty')
    disk.files.set('/spaces/Notes/Plan.md', 'ship it')
    disk.files.set('/spaces/Notes/Work/cat.png', new Uint8Array([1, 2]))
    disk.files.set('/spaces/Notes/.Inbox.md', '- [ ] eggs')
    disk.dirs.add('/spaces/Notes/.obsidian')
    disk.files.set('/spaces/Notes/.obsidian/app.json', '{}')
    disk.files.set('/spaces/Notes/.obsidian/workspace.json', '{}')
    disk.files.set('/spaces/Notes/.obsidian/plugins.json', 'theirs')
    const before = new Map(disk.files)
    const { ws, said } = workspace('/spaces/Notes')
    ws.during = () => disk.files.set('/spaces/Notes/Plan.md', 'ship it today')
    await convertAll(ws)
    const root = '/spaces/.orden/Notes/Notes'
    expect(said).toEqual([`space /spaces/Notes -> ${root}`])
    expect(ws.spaces[0]?.root).toBe(root)
    expect(ws.held).toEqual(['/spaces/Notes'])
    expect(await read(`${root}/Plan.md`)).toBe('ship it today')
    expect(await read(`${root}/.Inbox.md`)).toBe('- [ ] eggs')
    expect(new Uint8Array(await call<ArrayBuffer>('read_file', { path: `${root}/Work/cat.png` }))).toEqual(
      new Uint8Array([1, 2]),
    )
    expect(await call('path_exists', { path: `${root}/Empty` })).toBe(true)
    expect(await call('path_exists', { path: `${root}/.obsidian/app.json` })).toBe(true)
    expect(await call('path_exists', { path: `${root}/.obsidian/workspace.json` })).toBe(true)
    expect(await call('path_exists', { path: `${root}/.obsidian/plugins.json` })).toBe(false)
    expect(disk.rehomed).toEqual([`/spaces/Notes -> ${root}`])
    for (const [path, held] of before) {
      if (path !== '/spaces/Notes/Plan.md') expect(disk.files.get(path)).toEqual(held)
    }
    expect(await call('list_spaces')).toEqual([{ name: 'Notes', path: root }])
    const backup = [...disk.dirs].find((one) => one.startsWith('/spaces/.orden/.backups/Notes '))
    expect(disk.files.get(`${backup ?? ''}/Plan.md`)).toBe('ship it')
    expect(disk.files.get(`${backup ?? ''}/Work/cat.png`)).toEqual(new Uint8Array([1, 2]))
    await convertAll(ws)
    expect(said).toHaveLength(1)
    await call('delete_space', { path: root })
    expect(await call('list_spaces')).toEqual([])
  })
  test('a kept space the disk would not delete is still open, its notes read and written', async () => {
    const { path: root } = await call<{ path: string }>('create_space', { name: 'Stays' })
    await put(`${root}/Plan.md`, 'ship it')
    for (const command of ['delete_space', 'trash_item']) {
      const refused = (asked: string, args: Record<string, unknown>) => {
        if (args.path === '/spaces/.orden/Stays' && /^(delete_folder|trash_item)$/.test(asked))
          throw new Error('in use')
      }
      await expect(tapped(refused, () => call(command, { path: root, kind: 'space' }))).rejects.toThrow('in use')
      expect(await read(`${root}/Plan.md`)).toBe('ship it')
    }
    await put(`${root}/Plan.md`, 'shipped')
    expect(await read(`${root}/Plan.md`)).toBe('shipped')
  })
  test('stays the folder where a copy does not read back as it was', async () => {
    const { convertSpace } = await import('./convert')
    disk.dirs.add('/spaces/Notes')
    disk.files.set('/spaces/Notes/Plan.md', 'ship it')
    const { ws, said } = workspace('/spaces/Notes')
    const garbled = (command: string, args: Record<string, unknown>) =>
      command === 'write_bytes' && String(args.path).includes('/.entries/')
        ? { ...args, bytes: Uint8Array.of(0) }
        : args
    expect(await tapped(garbled, () => convertSpace(ws, 's0'))).toBe(false)
    expect(said).toEqual([])
    expect(ws.spaces[0]?.root).toBe('/spaces/Notes')
    expect(disk.dirs.has('/spaces/.orden/Notes')).toBe(false)
    expect(await call('list_spaces')).toEqual([{ name: 'Notes', path: '/spaces/Notes' }])
  })
  test('is converted whatever this device has stored, one an older build turned back too', async () => {
    for (const stored of [null, 'off', 'on']) {
      if (stored === null) localStorage.removeItem('orden:keep-spaces')
      else localStorage.setItem('orden:keep-spaces', stored)
      const name = `Notes ${String(stored)}`
      disk.dirs.add(`/spaces/${name}`)
      disk.files.set(`/spaces/${name}/Plan.md`, 'ship it')
      disk.dirs.add('/spaces/.orden')
      disk.files.set('/spaces/.orden/.folders', `/spaces/${name}\n`)
      const { ws, said } = workspace(`/spaces/${name}`)
      await convertAll(ws)
      const root = `/spaces/.orden/${name}/${name}`
      expect(said).toEqual([`space /spaces/${name} -> ${root}`])
      expect(await read(`${root}/Plan.md`)).toBe('ship it')
    }
    expect((await call<{ path: string }[]>('list_spaces')).map((one) => one.path)).toEqual([
      '/spaces/.orden/Notes null/Notes null',
      '/spaces/.orden/Notes off/Notes off',
      '/spaces/.orden/Notes on/Notes on',
    ])
  })
})
describe('a list Orden keeps beside its spaces that will not read (lxorb/orden-issues#2240)', () => {
  async function kept() {
    disk.dirs.add('/spaces/Notes')
    disk.files.set('/spaces/Notes/Plan.md', 'ship it')
    await convertAll(workspace('/spaces/Notes').ws)
  }
  const odd = new Uint8Array([0xff, 0xfe, 0x00])
  test('is not written over when a space is removed, and the space stays', async () => {
    await kept()
    disk.files.set('/spaces/.orden/.retired', odd)
    await expect(call('delete_space', { path: '/spaces/.orden/Notes/Notes' })).rejects.toThrow('will not read')
    expect(disk.files.get('/spaces/.orden/.retired')).toBe(odd)
    expect(await read('/spaces/.orden/Notes/Notes/Plan.md')).toBe('ship it')
    disk.files.delete('/spaces/.orden/.retired')
  })
  test('where a kept space says where it came from, stops that folder from being converted again', async () => {
    await kept()
    disk.files.set('/spaces/.orden/Notes/.from', odd)
    disk.dirs.add('/spaces/Other')
    await expect(convertAll(workspace('/spaces/Other').ws)).rejects.toThrow('.from will not read')
    disk.files.set('/spaces/.orden/Notes/.from', '/spaces/Notes')
  })
  test('stops a folder from being converted again rather than taken for empty', async () => {
    await kept()
    disk.files.set('/spaces/.orden/.retired', odd)
    disk.dirs.add('/spaces/Other')
    await expect(convertAll(workspace('/spaces/Other').ws)).rejects.toThrow('will not read')
    disk.files.delete('/spaces/.orden/.retired')
  })
  test('nor is a folder of kept spaces that will not be listed taken for none', async () => {
    await kept()
    const locked = (command: string, args: Record<string, unknown>) => {
      if (command === 'read_tree' && args.root === '/spaces/.orden') throw new Error('in use')
    }
    await tapped(locked, async () => {
      await expect(call('list_spaces')).rejects.toThrow('in use')
      await expect(call('create_space', { name: 'Notes' })).rejects.toThrow('in use')
      await expect(convertAll(workspace('/spaces/Notes').ws)).rejects.toThrow('in use')
    })
  })
})
describe('a space written out as Markdown and folders', () => {
  test('is every file of it where it is, its inbox too, into a folder of its own', async () => {
    const { exportSpaceTo } = await import('./export')
    const made = await call<{ path: string }>('create_space', { name: 'Plans' })
    await put(`${made.path}/Work/Plan.md`, 'ship it')
    await put(`${made.path}/.Inbox.md`, '- [ ] eggs')
    await call('write_bytes', { path: `${made.path}/cat.png`, base64: 'AQI=' })
    disk.dirs.add('/picked/Plans')
    expect(await exportSpaceTo(made.path, 'Plans', '/picked')).toBe('/picked/Plans 2')
    expect(disk.files.get('/picked/Plans 2/Work/Plan.md')).toEqual(new TextEncoder().encode('ship it'))
    expect(disk.files.get('/picked/Plans 2/.Inbox.md')).toEqual(new TextEncoder().encode('- [ ] eggs'))
    expect(disk.files.get('/picked/Plans 2/cat.png')).toEqual(new Uint8Array([1, 2]))
  })
  test('turns what a disk cannot hold into look-alikes, path part by path part', async () => {
    const { exportSpaceTo } = await import('./export')
    const made = await call<{ path: string }>('create_space', { name: 'Odd' })
    await put(`${made.path}/Q1: costs/What? Now.md`, 'ask')
    await call('write_note', { path: `${made.path}/CON.md`, content: 'device', arrived: true })
    await exportSpaceTo(made.path, 'Odd', '/picked')
    expect(disk.files.get('/picked/Odd/Q1： costs/What？ Now.md')).toEqual(new TextEncoder().encode('ask'))
    expect(disk.files.get('/picked/Odd/ＣON.md')).toEqual(new TextEncoder().encode('device'))
  })
  test('is the same from a space that is a folder', async () => {
    const { exportSpaceTo } = await import('./export')
    disk.dirs.add('/spaces/Disk')
    disk.dirs.add('/spaces/Disk/Work')
    disk.files.set('/spaces/Disk/Work/Plan.md', 'ship it')
    disk.files.set('/spaces/Disk/.Inbox.md', '- [ ] eggs')
    await exportSpaceTo('/spaces/Disk', 'Disk', '/picked')
    expect(disk.files.get('/picked/Disk/Work/Plan.md')).toEqual(new TextEncoder().encode('ship it'))
    expect(disk.files.get('/picked/Disk/.Inbox.md')).toEqual(new TextEncoder().encode('- [ ] eggs'))
  })
})
describe('a space written out leaves out what it is told to (lxorb/orden-issues#1033)', () => {
  test('writes nothing of a file left out, and still the rest', async () => {
    const { exportSpaceTo } = await import('./export')
    disk.dirs.add('/spaces/Kept')
    disk.dirs.add('/spaces/Kept/Diary')
    disk.files.set('/spaces/Kept/Diary/Day.md', 'what I felt')
    disk.files.set('/spaces/Kept/Plan.md', 'ship it')
    const asked: string[] = []
    const left = (path: string) => {
      asked.push(path)
      return path.startsWith('Diary/')
    }
    await exportSpaceTo('/spaces/Kept', 'Kept', '/picked', () => null, left)
    expect(asked).toContain('Diary/Day.md')
    expect(disk.files.has('/picked/Kept/Diary/Day.md')).toBe(false)
    expect(disk.files.get('/picked/Kept/Plan.md')).toEqual(new TextEncoder().encode('ship it'))
  })
})
describe("a space written out keeps each note's own metadata (#1210)", () => {
  test("writes a note's icon and cover back as front matter, and leaves the rest as it is", async () => {
    const { exportSpaceTo } = await import('./export')
    disk.dirs.add('/spaces/Disk')
    disk.dirs.add('/spaces/Disk/Work')
    disk.files.set('/spaces/Disk/Work/Plan.md', '# Plan\n')
    disk.files.set('/spaces/Disk/Bare.md', 'words\n')
    disk.files.set('/spaces/Disk/cat.png', 'AQI=')
    const meta: Record<string, Record<string, string>> = {
      'Work/Plan.md': { icon: 'rocket', 'icon-color': 'red', cover: 'cat.png' },
      'cat.png': { icon: 'ignored' },
    }
    await exportSpaceTo('/spaces/Disk', 'Disk', '/picked', (path) => meta[path] ?? null)
    const read = (path: string) => new TextDecoder().decode(disk.files.get(path) as Uint8Array)
    expect(read('/picked/Disk/Work/Plan.md')).toBe('---\nicon: rocket\nicon-color: red\ncover: cat.png\n---\n# Plan\n')
    expect(read('/picked/Disk/Bare.md')).toBe('words\n')
  })
  test('and a note that is not UTF-8 goes out byte for byte', async () => {
    const { exportSpaceTo } = await import('./export')
    const latin = new Uint8Array([0x43, 0x61, 0x66, 0xe9])
    disk.dirs.add('/spaces/Disk')
    disk.files.set('/spaces/Disk/Old.md', latin)
    await exportSpaceTo('/spaces/Disk', 'Disk', '/picked', () => ({ icon: 'rocket' }))
    expect(disk.files.get('/picked/Disk/Old.md')).toEqual(latin)
  })
})
describe("a space written out for an agent's command (#1078)", () => {
  test('goes into the folder its path names, and the dialog is never shown', async () => {
    const { exportSpace } = await import('./export')
    disk.dirs.add('/spaces/Disk')
    disk.files.set('/spaces/Disk/Plan.md', 'ship it')
    const asked: boolean[] = []
    const answer = (write: boolean) => {
      asked.push(write)
      return Promise.resolve('/agent')
    }
    const opened = dialogs.opened
    expect(
      await exportSpace(
        '/spaces/Disk',
        'Disk',
        () => null,
        () => false,
        answer,
      ),
    ).toBe('/agent/Disk')
    expect(asked).toEqual([true])
    expect(dialogs.opened).toBe(opened)
    expect(disk.files.get('/agent/Disk/Plan.md')).toEqual(new TextEncoder().encode('ship it'))
  })
  test('writes nothing where the crate refused the path', async () => {
    const { exportSpace } = await import('./export')
    disk.dirs.add('/spaces/Disk')
    disk.files.set('/spaces/Disk/Plan.md', 'ship it')
    const files = disk.files.size
    const opened = dialogs.opened
    expect(
      await exportSpace(
        '/spaces/Disk',
        'Disk',
        () => null,
        () => false,
        () => Promise.resolve(null),
      ),
    ).toBeNull()
    expect(disk.files.size).toBe(files)
    expect(dialogs.opened).toBe(opened)
  })
  test('shows the reader the dialog when no agent answered it', async () => {
    const { exportSpace } = await import('./export')
    disk.dirs.add('/spaces/Disk')
    disk.files.set('/spaces/Disk/Plan.md', 'ship it')
    const opened = dialogs.opened
    expect(
      await exportSpace(
        '/spaces/Disk',
        'Disk',
        () => null,
        () => false,
        undefined,
      ),
    ).toBe('/shown/Disk')
    expect(dialogs.opened).toBe(opened + 1)
  })
})
describe('a kept space the launch has not mounted yet', () => {
  test('is waited for and read off its index, never listed as a folder of nothing', async () => {
    const { listInternal } = await import('./watch')
    const { keptShaped } = await import('../../../platform/src/api')
    const folder = '/spaces/.orden/Plans'
    disk.dirs.add('/spaces/.orden')
    disk.dirs.add(folder)
    disk.files.set(`${folder}/Plans`, '')
    disk.files.set(`${folder}/.entries/k1.md`, 'ship it')
    const entry = { key: 'k1.md', made: 1, modified: 1, size: 7 }
    disk.files.set(
      `${folder}/.index.0.json`,
      JSON.stringify({ index: 1, gen: 1, paths: { 'Plan.md': entry }, trash: [] }),
    )
    expect(keptShaped(`${folder}/Plans`)).toBe(true)
    expect(keptShaped('/spaces/Plans')).toBe(false)
    expect(keptShaped('/spaces/.orden/Plans/Other')).toBe(false)
    expect((await listInternal(`${folder}/Plans`))?.map((one) => one.path)).toEqual([`${folder}/Plans/Plan.md`])
    expect(await listInternal('/spaces/Disk')).toBeNull()
  })
})
describe('a kept space whose index cannot be read', () => {
  test('writes nothing and never reads as empty, reports an index that will not read again, and is whole once it reads', async () => {
    const index = (gen: number, ...names: string[]) =>
      JSON.stringify({
        index: 1,
        gen,
        paths: Object.fromEntries(names.map((name) => [name, { key: `${name}.k`, made: 1, modified: 1, size: 1 }])),
        trash: [],
      })
    const whole = [index(1, 'A.md'), index(2, 'A.md', 'B.md')]
    const newer = new TextEncoder().encode(index(2, 'A.md', 'Caf\u00e9.md'))
    const cut = newer.slice(0, newer.indexOf(0xc3) + 1)
    const kept: Record<string, { slots: (string | Uint8Array | null)[]; locked: number[] }> = {
      Newest: { slots: whole, locked: [1] },
      Older: { slots: whole, locked: [0] },
      Both: { slots: whole, locked: [0, 1] },
      Torn: { slots: ['{"index":1,"gen":3,"pa', '{"index":1,"gen":4,"pa'], locked: [] },
      Alone: { slots: ['{"index":1,"gen":1,"pa', null], locked: [] },
      Later: { slots: [index(1, 'A.md'), '{"index":2,"gen":2,"paths":{}}'], locked: [] },
      Split: { slots: [index(1, 'A.md'), cut], locked: [] },
    }
    const passing = ['Newest', 'Older', 'Both']
    const broken = ['Torn', 'Alone', 'Later']
    const reason = (name: string) => (name === 'Later' ? 'cannot be read' : 'invariant broken')
    const locked = new Set<string>()
    const slots = new Map<string, string | Uint8Array>()
    disk.dirs.add('/spaces/.orden')
    for (const [name, one] of Object.entries(kept)) {
      const folder = `/spaces/.orden/${name}`
      disk.dirs.add(folder)
      disk.files.set(`${folder}/${name}`, '')
      disk.files.set(`${folder}/.entries/A.md.k`, 'a')
      disk.files.set(`${folder}/.entries/B.md.k`, 'b')
      one.slots.forEach((held, at) => {
        if (held === null) return
        disk.files.set(`${folder}/.index.${String(at)}.json`, held)
        slots.set(`${folder}/.index.${String(at)}.json`, held)
      })
      for (const at of one.locked) locked.add(`${folder}/.index.${String(at)}.json`)
    }
    const inUse = (command: string, args: Record<string, unknown>) => {
      if (/^read_(note|file)$/.test(command) && locked.has(String(args.path))) throw new Error('the file is in use')
    }
    const root = (name: string) => `/spaces/.orden/${name}/${name}`
    const refused = async (name: string, why: string) => {
      await expect(put(`${root(name)}/C.md`, 'c')).rejects.toThrow(why)
      await expect(call('read_tree', { root: root(name) })).rejects.toThrow(why)
    }
    const untouched = (names: string[]) => {
      for (const [path, held] of slots) {
        if (names.some((name) => path.startsWith(`/spaces/.orden/${name}/`))) expect(disk.files.get(path)).toEqual(held)
      }
    }
    await tapped(inUse, async () => {
      expect((await call<{ name: string }[]>('list_spaces')).map((one) => one.name)).toEqual(Object.keys(kept).sort())
      for (const name of passing) await refused(name, 'the file is in use')
      for (const name of broken) await refused(name, reason(name))
    })
    untouched([...passing, ...broken])
    for (const name of broken) await refused(name, reason(name))
    brokeAsMeant('a kept space has an index this build can read')
    untouched(broken)
    for (const name of passing) {
      await put(`${root(name)}/C.md`, 'c')
      for (const one of ['A', 'B', 'C']) expect(await read(`${root(name)}/${one}.md`)).toBe(one.toLowerCase())
    }
    await put(`${root('Split')}/C.md`, 'c')
    expect(await read(`${root('Split')}/A.md`)).toBe('a')
    expect(await read(`${root('Split')}/C.md`)).toBe('c')
  })
})
describe('a kept space whose index reads again', () => {
  test('tells the person while it cannot be read, and has every listener read it whole once it can', async () => {
    const { hearInternal } = await (await import('../api')).keptMounts()
    const { busy } = await import('../../../ui-kit/src/api')
    const folder = '/spaces/.orden/Plans'
    const root = `${folder}/Plans`
    const entry = { key: 'k1.md', made: 1, modified: 1, size: 7 }
    disk.dirs.add('/spaces/.orden')
    disk.dirs.add(folder)
    disk.files.set(root, '')
    disk.files.set(`${folder}/.entries/k1.md`, 'ship it')
    disk.files.set(
      `${folder}/.index.0.json`,
      JSON.stringify({ index: 1, gen: 1, paths: { 'Plan.md': entry }, trash: [] }),
    )
    const inUse = (command: string, args: Record<string, unknown>) => {
      if (command === 'read_file' && String(args.path).endsWith('.index.0.json')) throw new Error('the file is in use')
    }
    const scans: boolean[] = []
    const stop = await tapped(inUse, async () => {
      expect(await call('list_spaces')).toEqual([{ name: 'Plans', path: root }])
      expect(busy.trouble).toContain('Plans')
      const stop = hearInternal(root, (news) => scans.push(news.scan))
      await expect(call('read_tree', { root })).rejects.toThrow('the file is in use')
      return stop
    })
    expect(scans).toEqual([])
    const tree = await call<{ children: { name: string }[] }>('read_tree', { root })
    expect(tree.children.map((one) => one.name)).toEqual(['Plan.md'])
    expect(scans).toEqual([true])
    stop?.()
  })
})
describe('the newest index a kept space has had', () => {
  test('is never set back by a window that wrote an older one', async () => {
    const made = await call<{ path: string }>('create_space', { name: 'Plans' })
    const newest = 'orden:internal-index:/spaces/.orden/Plans'
    await put(`${made.path}/Plan.md`, 'one')
    said.set(newest, '9')
    await put(`${made.path}/Plan.md`, 'two')
    expect(said.get(newest)).toBe('9')
    expect(await read(`${made.path}/Plan.md`)).toBe('two')
  })
})
describe('a file in a kept space that will not read for a moment', () => {
  test('is still there: a paste or a copy onto its name never writes over it', async () => {
    const made = await call<{ path: string }>('create_space', { name: 'Plans' })
    await put(`${made.path}/Plan.md`, 'plan')
    await put(`${made.path}/Goals.md`, 'goals')
    await call('save_asset', { notePath: `${made.path}/Plan.md`, name: 'photo.png', bytes: new Uint8Array([1, 2, 3]) })
    const held = new Map([...disk.files].filter(([path]) => path.includes('/.entries/')))
    const inUse = (command: string, args: Record<string, unknown>) => {
      if (/^read_(note|file)$/.test(command) && held.has(String(args.path))) throw new Error('the file is in use')
    }
    await tapped(inUse, async () => {
      await call('save_asset', {
        notePath: `${made.path}/Plan.md`,
        name: 'photo.png',
        bytes: new Uint8Array([9]),
      }).catch(() => undefined)
      await call('copy_path', { from: `${made.path}/Plan.md`, to: `${made.path}/Goals.md` }).catch(() => undefined)
    })
    for (const [path, bytes] of held) expect(disk.files.get(path)).toEqual(bytes)
    expect(await read(`${made.path}/Goals.md`)).toBe('goals')
  })
})
describe('making a folder a kept space, whatever happens on the way', () => {
  const notes = () => {
    disk.dirs.add('/spaces/Notes')
    disk.dirs.add('/spaces/Notes/Work')
    disk.files.set('/spaces/Notes/Plan.md', 'ship it')
    disk.files.set('/spaces/Notes/Work/Old.md', 'old')
  }
  test('stays the folder, whole, where the disk fills up halfway', async () => {
    const { convertSpace } = await import('./convert')
    notes()
    const before = new Map(disk.files)
    const { ws, said } = workspace('/spaces/Notes')
    let written = 0
    const full = (command: string, args: Record<string, unknown>) => {
      if (command === 'write_bytes' && String(args.path).includes('/.entries/') && ++written > 1) {
        throw new Error('No space left on device')
      }
    }
    expect(await tapped(full, () => convertSpace(ws, 's0'))).toBe(false)
    expect(said).toEqual([])
    for (const [path, held] of before) expect(disk.files.get(path)).toEqual(held)
    expect(disk.dirs.has('/spaces/.orden/Notes')).toBe(false)
    expect(await call('list_spaces')).toEqual([{ name: 'Notes', path: '/spaces/Notes' }])
  })
  test('cut short by a crash, is never listed half made, and goes on from where it stopped', async () => {
    const { convertAll } = await import('./convert')
    const { InternalFolder } = await import('./folder')
    const { folderBytes } = await import('./bytes')
    notes()
    disk.dirs.add('/spaces/.orden/.backups/Notes earlier')
    disk.files.set('/spaces/.orden/.backups/Notes earlier/Plan.md', 'ship it')
    const half = '/spaces/.orden/Notes'
    disk.files.set(`${half}/.converting`, '/spaces/Notes\n/spaces/.orden/.backups/Notes earlier\n')
    const world = { now: () => 1, key: () => crypto.randomUUID(), foldsCase: false }
    const before = await InternalFolder.open(half, folderBytes(half), world)
    await before.adopt('Plan.md', new TextEncoder().encode('ship it'))
    await before.adopt('Work/Old.md', new TextEncoder().encode('ol'))
    await before.save()
    before.close()
    expect(await call('list_spaces')).toEqual([{ name: 'Notes', path: '/spaces/Notes' }])
    const written: string[] = []
    const counted = (command: string, args: Record<string, unknown>) => {
      if (command === 'write_bytes' && String(args.path).includes('/.entries/')) {
        written.push(String(args.path))
      }
    }
    const { ws, said } = workspace('/spaces/Notes')
    await tapped(counted, () => Promise.all([convertAll(ws), convertAll(ws)]))
    const root = '/spaces/.orden/Notes/Notes'
    expect(said).toEqual([`space /spaces/Notes -> ${root}`])
    expect(written).toHaveLength(1)
    expect(disk.files.has(`${half}/.converting`)).toBe(false)
    expect(await read(`${root}/Plan.md`)).toBe('ship it')
    expect(await read(`${root}/Work/Old.md`)).toBe('old')
    expect([...disk.dirs].filter((one) => /^\/spaces\/\.orden\/\.backups\/[^/]+$/.test(one))).toEqual([
      '/spaces/.orden/.backups/Notes earlier',
    ])
  })
  test('takes a free name where Orden already keeps a space of that name', async () => {
    const { convertSpace } = await import('./convert')
    notes()
    disk.dirs.add('/spaces/.orden')
    disk.dirs.add('/spaces/.orden/Notes')
    disk.files.set('/spaces/.orden/Notes/Notes', '')
    const { ws, said } = workspace('/spaces/Notes')
    expect(await convertSpace(ws, 's0')).toBe(true)
    const root = '/spaces/.orden/Notes 2/Notes 2'
    expect(said).toEqual([`space /spaces/Notes -> ${root}`])
    expect(ws.spaces[0]).toMatchObject({ name: 'Notes 2', root })
    expect(await read(`${root}/Plan.md`)).toBe('ship it')
    expect(await convertSpace(ws, 's0')).toBe(false)
  })
  test('writes the new folder through the list of spaces every window shares, the id kept', async () => {
    const { convertSpace } = await import('./convert')
    notes()
    const { ws } = workspace('/spaces/Notes')
    localStorage.setItem('orden:spaces', JSON.stringify(ws.spaces))
    Object.defineProperty(ws, 'spaces', {
      get: () => JSON.parse(localStorage.getItem('orden:spaces') ?? '[]') as typeof ws.spaces,
      set: (next: typeof ws.spaces) => {
        localStorage.setItem('orden:spaces', JSON.stringify(next))
      },
    })
    expect(await convertSpace(ws, 's0')).toBe(true)
    expect(JSON.parse(localStorage.getItem('orden:spaces') ?? '[]')).toEqual([
      { id: 's0', name: expect.stringMatching(/^Notes/), root: expect.stringMatching(/^\/spaces\/\.orden\/Notes/) },
    ])
  })
  test('a half-made folder from an old build, with only its source named, is gone on with too', async () => {
    const { convertAll } = await import('./convert')
    notes()
    disk.dirs.add('/spaces/.orden')
    disk.dirs.add('/spaces/.orden/Notes')
    disk.files.set('/spaces/.orden/Notes/.converting', '/spaces/Notes')
    disk.files.set('/spaces/.orden/Notes/.entries/half.md', 'ship')
    const { ws, said } = workspace('/spaces/Notes')
    await convertAll(ws)
    const root = '/spaces/.orden/Notes/Notes'
    expect(said).toEqual([`space /spaces/Notes -> ${root}`])
    expect(await read(`${root}/Plan.md`)).toBe('ship it')
    expect([...disk.dirs].some((one) => one.startsWith('/spaces/.orden/.backups/Notes '))).toBe(true)
  })
  test('writes its index a handful of times, not once a file', async () => {
    const { convertSpace } = await import('./convert')
    disk.dirs.add('/spaces/Big')
    for (let at = 0; at < 450; at += 1) disk.files.set(`/spaces/Big/${String(at)}.md`, String(at))
    let indexed = 0
    const counted = (command: string, args: Record<string, unknown>) => {
      if (command === 'write_note' && /\/\.index\.[01]\.json$/.test(String(args.path))) indexed += 1
    }
    const { ws } = workspace('/spaces/Big')
    const seen: [number, number][] = []
    const told = {
      progress: (done: number, total: number) => seen.push([done, total]),
      failed: () => undefined,
    }
    expect(await tapped(counted, () => convertSpace(ws, 's0', told))).toBe(true)
    expect(indexed).toBeLessThan(10)
    expect(seen).toHaveLength(450)
    expect(seen.at(-1)).toEqual([450, 450])
    expect(await read('/spaces/.orden/Big/Big/449.md')).toBe('449')
  })
  test('shows how far it is while it goes, and says so when a space stays a folder', async () => {
    const { convertAll } = await import('./convert')
    const { busy } = await import('../../../ui-kit/src/busy.svelte')
    notes()
    disk.dirs.add('/spaces/Stuck')
    disk.files.set('/spaces/Stuck/Plan.md', 'stuck')
    const shown: string[] = []
    const stuck = (command: string, args: Record<string, unknown>) => {
      if (busy.told) shown.push(`${busy.label ?? ''} · ${busy.told}`)
      if (command === 'write_bytes' && String(args.path).startsWith('/spaces/.orden/Stuck/')) {
        throw new Error('No space left on device')
      }
    }
    const notesSpace = workspace('/spaces/Notes', '/spaces/Stuck').ws
    await tapped(stuck, () => convertAll(notesSpace))
    expect(shown).toContain('Moving Notes into Orden’s storage · 2 of 2')
    expect(busy.told).toBeNull()
    expect(busy.active).toBe(false)
    expect(busy.trouble).toContain('Stuck')
    expect(busy.trouble).not.toContain('Notes,')
    expect(notesSpace.spaces[1]?.root).toBe('/spaces/Stuck')
    expect(disk.files.get('/spaces/Stuck/Plan.md')).toBe('stuck')
    expect(disk.dirs.has('/spaces/.orden/Stuck')).toBe(false)
    busy.clear()
  })
  test('converts once when two windows ask at once', async () => {
    notes()
    const { convertAll } = await import('./convert')
    const away = './convert?window=two'
    const other = (await import(away)) as typeof import('./convert')
    expect(other.convertAll).not.toBe(convertAll)
    const one = workspace('/spaces/Notes')
    const two = workspace('/spaces/Notes')
    await Promise.all([convertAll(one.ws), other.convertAll(two.ws)])
    const root = '/spaces/.orden/Notes/Notes'
    expect([...one.said, ...two.said]).toEqual([`space /spaces/Notes -> ${root}`])
    const { busy } = await import('../../../ui-kit/src/busy.svelte')
    expect(busy.trouble).toBeNull()
    expect(disk.files.has(root)).toBe(true)
    expect([...disk.files.keys()].filter((one) => one.includes('/.backups/'))).toHaveLength(2)
    expect(await call('list_spaces')).toEqual([{ name: 'Notes', path: root }])
    expect([...disk.dirs].filter((dir) => /^\/spaces\/\.orden\/[^/.][^/]*$/.test(dir))).toEqual([
      '/spaces/.orden/Notes',
    ])
    expect(await read(`${root}/Work/Old.md`)).toBe('old')
  })
  test('keeps names of every kind, and refuses two that are one name here', async () => {
    const { convertSpace } = await import('./convert')
    disk.dirs.add('/spaces/Notes')
    disk.dirs.add('/spaces/Notes/日本語')
    const odd = ['Ünïcode café.md', '日本語/ノート.md', 'a #b%c&+.md', '😀 smile.md', 'Ω.pages']
    for (const name of odd) disk.files.set(`/spaces/Notes/${name}`, name)
    const { ws } = workspace('/spaces/Notes')
    expect(await convertSpace(ws, 's0')).toBe(true)
    for (const name of odd) expect(await read(`/spaces/.orden/Notes/Notes/${name}`)).toBe(name)
    disk.dirs.add('/spaces/Twice')
    disk.files.set('/spaces/Twice/plan.md', 'one')
    disk.files.set('/spaces/Twice/Plan.md', 'two')
    const twice = workspace('/spaces/Twice')
    expect(await convertSpace(twice.ws, 's0')).toBe(false)
    expect(disk.files.get('/spaces/Twice/plan.md')).toBe('one')
    expect(disk.files.get('/spaces/Twice/Plan.md')).toBe('two')
  })
})
