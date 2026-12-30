import { providePort, wasOf } from '@orden/contracts'
import 'fake-indexeddb/auto'
import { beforeEach, afterEach, describe, expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../../test/storage'
import { brokeAsMeant } from '../../../../../test/invariants'
import { inShort, overRead, saved } from '../../../../../test/look'

vi.hoisted(() =>
  vi.stubGlobal('window', Object.assign(new EventTarget(), { __TAURI_INTERNALS__: { transformCallback: () => 0 } })),
)
vi.mock('../../../crate/src/native', () => ({
  invoke: (command: string, args?: Record<string, unknown>) => disk.invoke(command, args),
  asked: (command: string, args?: Record<string, unknown>) => disk.invoke(command, args),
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
const { MemoryCrate, insideOf } = await import('./memory')
const disk = new MemoryCrate('/spaces')
const { internalInvoke } = await import('./route')
const { mountOf, unmount } = await import('./roots')
const { letGoWorking } = await import('./work')
const { exportSpace, exportSpaceTo } = await import('./export')
const { clearOwed, workingPath } = await import('../api')
const { convertAll, convertSpace } = await import('./convert')
const { busy } = await import('../../../ui-kit/src/api')
providePort('backend.internal', { invoke: internalInvoke })
type Args = Record<string, unknown>
type Kept = Parameters<typeof import('../api').openKept>[0]
const short = inShort(internalInvoke)
const call = <T>(command: string, args: Args = {}) => short<T>(command, args)
const read = (path: string) => call('read_note', { path })
const put = (path: string, content: string, more = {}) => saved(internalInvoke, path, content, more)
const made = async (name: string) => (await call<{ path: string }>('create_space', { name })).path
const kept = (name: string) => `/spaces/.orden/${name}/${name}`
const working = async (name: string) => String(await workingPath(kept(name)))
const keeps = async (name: string) => {
  const mount = mountOf(kept(name))?.mount
  if (!mount) throw new Error(`${name} is not kept`)
  return insideOf(mount.folder)
}
const entries = () => [...disk.files.keys()].filter((path) => path.includes('/.entries/'))
const failing = (fails: (command: string, path: string) => boolean) => (command: string, args: Args) => {
  const path = String(args.path ?? args.root)
  if (fails(command, path)) throw new Error(`${path} is in use`)
}
const indexOf = (gen: number, ...names: string[]) =>
  JSON.stringify({
    index: 1,
    gen,
    paths: Object.fromEntries(names.map((name) => [name, { key: `${name}.k`, made: 1, modified: 1, size: 1 }])),
    trash: [],
  })
const earlier = (name: string, slots: (string | Uint8Array | null)[]) => {
  const all = { [name]: '', '.entries/A.md.k': 'a', '.entries/B.md.k': 'b' }
  const index = slots.flatMap((held, at) => (held === null ? [] : [[`.index.${String(at)}.json`, held] as const]))
  disk.fill(`/spaces/.orden/${name}`, { ...all, ...Object.fromEntries(index) })
}
function workspace(...names: string[]) {
  const said: string[] = []
  const ws = {
    spaces: names.map((name, at) => ({ id: `s${String(at)}`, name, root: `/spaces/${name}` })),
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
  }
  return { ws, said }
}
const holding = (...names: string[]) => {
  const records = names.map((name) => ({ id: name, name, root: kept(name), removed: '' }))
  said.set('orden:spaces', JSON.stringify(records))
}
disk.put('/spaces', null)
afterEach(async () => {
  for (const { path } of await call<{ path: string }[]>('list_spaces')) {
    if (path.includes('/.orden/')) await call('trash_item', { path, kind: 'space' })
  }
  disk.clear()
  disk.put('/spaces', null)
  said.clear()
  busy.troubles.only()
})
describe('a new space', () => {
  test("is a folder of Orden's own, listed beside the crate's, its root a file nothing goes under", async () => {
    disk.put('/spaces/Disk', null)
    expect(await call('create_space', { name: 'Plans' })).toEqual({ name: 'Plans', path: kept('Plans') })
    expect(await call('list_spaces')).toEqual([
      { name: 'Disk', path: '/spaces/Disk' },
      { name: 'Plans', path: kept('Plans') },
    ])
    await put(`${kept('Plans')}/Work/Plan.md`, 'ship it')
    expect(await read(`${kept('Plans')}/Work/Plan.md`)).toBe('ship it')
    expect(Object.values(disk.inside('/spaces/.orden/Plans/.entries'))).toEqual(['ship it'])
    expect(() => disk.put(`${kept('Plans')}/Lost.md`, 'x')).toThrow('is a file')
    expect(await made('Disk')).toBe(kept('Disk 2'))
  })
  test('made of a half one is written where it stays, and no space, nor in any list, until its one rename', async () => {
    const half = '/spaces/.orden/.import.orden.tmp/.import.orden.tmp'
    disk.put('/spaces/.orden/.import.orden.tmp/.entries/left.md', 'by a crash')
    await call('delete_folder', { path: half })
    await call('create_folder', { path: half })
    await put(`${half}/Deep/Plan.md`, 'ship it')
    expect(entries()).toHaveLength(1)
    const [bytes] = entries()
    expect(await call('list_spaces')).toEqual([])
    expect(await call('rename_space', { from: half, name: 'Brain' })).toEqual({ name: 'Brain', path: kept('Brain') })
    expect(entries()).toEqual([bytes?.replace('.import.orden.tmp', 'Brain')])
    expect(await read(`${kept('Brain')}/Deep/Plan.md`)).toBe('ship it')
    await call('delete_folder', { path: half })
    await call('create_folder', { path: half })
    await put(`${half}/A.md`, 'a')
    await call('delete_folder', { path: half })
    expect(mountOf(half)).toBeNull()
    expect([entries().length, disk.dirs.has('/spaces/.orden/.import.orden.tmp')]).toEqual([1, false])
  })
  test('is found where an earlier session left it, and renamed with nothing in it moving', async () => {
    earlier('Plans', [indexOf(1, 'A.md')])
    disk.dirs.delete(kept('Plans'))
    disk.files.delete(kept('Plans'))
    expect(await call('list_spaces')).toEqual([{ name: 'Plans', path: kept('Plans') }])
    expect(disk.files.has(kept('Plans'))).toBe(true)
    expect(await read(`${kept('Plans')}/A.md`)).toBe('a')
    expect(await call('rename_space', { from: kept('Plans'), name: 'Goals' })).toMatchObject({ path: kept('Goals') })
    expect(await read(`${kept('Goals')}/A.md`)).toBe('a')
    expect(disk.files.get('/spaces/.orden/Goals/.entries/A.md.k')).toBe('a')
    expect(disk.files.has('/spaces/.orden/Goals/Plans')).toBe(false)
    expect(await call('list_spaces')).toEqual([{ name: 'Goals', path: kept('Goals') }])
  })
  test('left by an earlier session is waited for and read off its index, never listed as a folder of nothing', async () => {
    const { listInternal } = await import('./watch')
    earlier('Plans', [indexOf(1, 'A.md')])
    expect((await listInternal(kept('Plans')))?.map((one) => one.path)).toEqual([`${kept('Plans')}/A.md`])
    expect(await listInternal('/spaces/Disk')).toBeNull()
  })
  test('is asked for beside the others, so no space is waited for before the next, and none is opened twice', async () => {
    for (const name of ['A', 'B', 'C']) earlier(name, [indexOf(1, 'A.md')])
    const asked: string[] = []
    let all = (): void => undefined
    const every = new Promise<void>((done) => (all = done))
    const together = (command: string, args: Args) => {
      if (command !== 'read_file' || !String(args.path).endsWith('.index.log')) return undefined
      asked.push(String(args.path))
      if (asked.length === 3) all()
      return every
    }
    const list = () => call<{ name: string }[]>('list_spaces')
    const [listed] = await disk.during(together, () => Promise.all([list(), list()]))
    expect(asked).toHaveLength(3)
    expect(listed.map((one) => one.name)).toEqual(['A', 'B', 'C'])
  })
  test('is known from one question, and from none where the host read it ahead', async () => {
    const { listedWith, openKept } = await import('../api')
    for (const name of ['A', 'B']) earlier(name, [indexOf(1, 'A.md')])
    disk.put('/spaces/.orden/B/.from', '/spaces/Old\n')
    disk.put('/spaces/.orden/.retired', '/spaces/Gone\n')
    disk.put('/spaces/.orden/Half/.converting', '/elsewhere/Half\n')
    const ahead = (await disk.invoke('kept_spaces')) as Kept
    disk.calls.length = 0
    await openKept(ahead)
    const folders = ['Gone', 'New', 'Old'].map((name) => ({ name, path: `/spaces/${name}` }))
    expect((await listedWith(folders, ahead)).map((one) => one.path)).toEqual([kept('A'), kept('B'), '/spaces/New'])
    const told = disk.calls.filter(({ args }) => !/\.index\.|\/([AB])\/\1$/.test(String(args.path)))
    expect(told.map((one) => one.command)).toEqual([])
    await openKept(null)
    expect(disk.calls.map((one) => one.command)).toContain('kept_spaces')
  })
  test('takes a free name beside one that is still half moved in', async () => {
    disk.put('/spaces/.orden/Plans/.converting', '/elsewhere/Plans\n')
    expect(await made('Plans')).toBe(kept('Plans 2'))
    expect(await made('Goals')).toBe(kept('Goals'))
    const renaming = call('rename_space', { from: kept('Goals'), name: 'Plans' })
    await expect(renaming).rejects.toThrow('there is a space called Plans')
  })
  test('renamed while a save is on its way, takes the save along and leaves nothing under the old name', async () => {
    await made('Plans')
    await put(`${kept('Plans')}/Plan.md`, 'one')
    let release = (): void => undefined
    const slow = new Promise<void>((done) => (release = done))
    const slowly = (command: string, args: Args) =>
      command === 'write_note' && String(args.path).includes('Plans/.entries/') ? slow : undefined
    await disk.during(slowly, async () => {
      const saving = put(`${kept('Plans')}/Plan.md`, 'two')
      const renaming = call('rename_space', { from: kept('Plans'), name: 'Goals' })
      await vi.waitFor(() => expect(disk.dirs).toContain('/spaces/.orden/Goals'), { interval: 1 })
      release()
      await Promise.all([saving, renaming])
    })
    expect(await keeps('Goals')).toEqual({ 'Plan.md': 'two' })
    expect(disk.has('/spaces/.orden/Plans')).toBe(false)
  })
  test('keeps its name while its working folder cannot be moved, and takes that folder along once it can', async () => {
    await made('Plans')
    await put(`${kept('Plans')}/Plan.md`, 'one')
    const was = await working('Plans')
    const held = (command: string, args: Args) => {
      if (command === 'rename_note' && args.from === was) throw new Error('in use')
    }
    await disk.during(held, async () => {
      await expect(call('rename_space', { from: kept('Plans'), name: 'Goals' })).rejects.toThrow('in use')
    })
    expect(await call('list_spaces')).toEqual([{ name: 'Plans', path: kept('Plans') }])
    await call('rename_space', { from: kept('Plans'), name: 'Goals' })
    expect(await working('Goals')).toBe(was.replace('Plans', 'Goals'))
    expect([disk.has(was), disk.has(`${await working('Goals')}/Plan.md`)]).toEqual([false, true])
  })
  describe('with a working folder in use (lxorb/orden-issues#3254)', () => {
    async function binnedInUse() {
      await made('Plans')
      const was = await working('Plans')
      disk.fill(was, { 'Old.md': 'one', 'In/Kept.md': 'kept', '.DS_Store': 'x', 'In/.DS_Store': 'x' })
      const refused = failing((command, path) => command === 'trash_item' && path === was)
      const binned = await disk.during(refused, () =>
        call<{ id: string }>('trash_item', { path: kept('Plans'), kind: 'space' }),
      )
      return { was, binned }
    }
    test('makes way for one that starts with a folder of its own, and the folder goes at the next start', async () => {
      const { was } = await binnedInUse()
      await made('Plans')
      const now = await working('Plans')
      expect([await keeps('Plans'), disk.inside(now), disk.has(was)]).toEqual([{}, {}, true])
      await clearOwed()
      expect([disk.has(was), disk.has(now), disk.inside('/spaces/.orden/.work.gone')]).toEqual([false, true, {}])
      expect(disk.trash.map(({ name }) => name)).toEqual(['Plans'])
    })
    test.each(['New.md', '.git'])('goes to Recently deleted with a %s written into it since', async (name) => {
      const { was } = await binnedInUse()
      disk.put(`${was}/${name}`, 'two')
      await clearOwed()
      expect([disk.has(was), disk.trash.map(({ name }) => name)]).toEqual([false, ['Plans', was.split('/').pop()]])
    })
    test('takes the folder up again when it is restored', async () => {
      const { was, binned } = await binnedInUse()
      await call('restore_trash', { id: binned.id })
      await clearOwed()
      expect([await working('Plans'), disk.has(was)]).toEqual([was, true])
      expect(await keeps('Plans')).toEqual({ In: null, 'In/Kept.md': 'kept', 'Old.md': 'one' })
    })
  })
  test('goes on in the working folder an earlier version named after it, and in no other of its name', async () => {
    await made('Plans')
    const [now, former] = [await working('Plans'), '/spaces/.orden/.work/Plans']
    await letGoWorking('/spaces/.orden/Plans')
    await disk.invoke('rename_note', { from: now, to: former })
    const unread = failing((command, path) => command === 'look_note' && path.endsWith('/.work.json'))
    await disk.during(unread, () => expect(working('Plans')).rejects.toThrow('could not be read'))
    expect(await working('Plans')).toBe(former)
    await letGoWorking('/spaces/.orden/Plans')
    await disk.invoke('delete_folder', { path: former })
    disk.put(`${former}/Old.md`, 'of another space')
    expect(await working('Plans')).toBe(now)
    expect(await keeps('Plans')).toEqual({})
  })
  test('goes to Recently deleted whole and comes back from it, but not by one who says what it read', async () => {
    await made('Plans')
    await put(`${kept('Plans')}/Plan.md`, 'ship it')
    const bin = (was?: unknown) => call<{ id: string }>('trash_item', { path: kept('Plans'), kind: 'space', was })
    for (const was of ['none', { token: 'x' }, {}]) expect(await bin(was)).toBe('changed')
    const item = await bin()
    expect(item).toMatchObject({ kind: 'space' })
    expect(await call('list_spaces')).toEqual([])
    await call('restore_trash', { id: item.id })
    expect(await call('list_spaces')).toEqual([{ name: 'Plans', path: kept('Plans') }])
    expect(await keeps('Plans')).toEqual({ 'Plan.md': 'ship it' })
  })
  test('gives back all that is asked for at once, each under a name of its own (lxorb/orden-issues#3244)', async () => {
    const root = await made('Plans')
    const first = { 'a.md': 'one', 'a 2.md': 'two', 'F/x.md': 'three', 'F 2/y.md': 'four' }
    for (const [path, words] of Object.entries(first)) await put(`${root}/${path}`, words)
    const gone: string[] = []
    for (const [path, kind] of Object.entries({ 'a.md': 'note', 'a 2.md': 'note', F: 'folder', 'F 2': 'folder' }))
      gone.unshift((await call<{ id: string }>('trash_item', { path: `${root}/${path}`, kind })).id)
    await put(`${root}/a.md`, 'since')
    await put(`${root}/F/z.md`, 'since')
    const back = await Promise.all(gone.map((id) => call('restore_trash', { id })))
    expect(back).toEqual(['F 2', 'F 3', 'a 2.md', 'a 3.md'].map((path) => `${root}/${path}`))
    expect(await call('list_trash')).toEqual([])
    expect(await keeps('Plans')).toEqual({
      ...{ F: null, 'F/z.md': 'since', 'F 2': null, 'F 2/y.md': 'four', 'F 3': null, 'F 3/x.md': 'three' },
      ...{ 'a.md': 'since', 'a 2.md': 'two', 'a 3.md': 'one' },
    })
  })
  test('the disk would not delete is still open, its notes read and written', async () => {
    await made('Stays')
    await put(`${kept('Stays')}/Plan.md`, 'ship it')
    const { modified } = await call<{ modified: number }>('file_stamp', { path: `${kept('Stays')}/Plan.md` })
    await put(`${kept('Stays')}/Old.md`, 'binned')
    const old = await call<{ modified: number }>('file_stamp', { path: `${kept('Stays')}/Old.md` })
    const seen = { 'Plan.md': modified, 'Old.md': old.modified }
    for (const [held, how] of [
      [undefined, 'trash_item'],
      [seen, 'delete_folder'],
      [{ ...seen, 'Plan.md': modified + 1 }, 'trash_item'],
      ['binned', 'trash_item'],
    ] as const) {
      if (held === 'binned') await call('trash_item', { path: `${kept('Stays')}/Old.md`, kind: 'note' })
      const refused = failing((asked, path) => path === '/spaces/.orden/Stays' && asked === how)
      const going = disk.during(refused, () =>
        call('trash_item', { path: kept('Stays'), kind: 'space', held: held === 'binned' ? seen : held }),
      )
      await expect(going).rejects.toThrow('in use')
      expect(await read(`${kept('Stays')}/Plan.md`)).toBe('ship it')
    }
    await put(`${kept('Stays')}/Plan.md`, 'shipped')
    expect(await read(`${kept('Stays')}/Plan.md`)).toBe('shipped')
  })
  test('is never moved or taken away as a folder, and nothing in it leaves the spaces (lxorb/orden-issues#2552)', async () => {
    const path = await made('Notes')
    await put(`${path}/Notes.md`, 'home')
    for (const [command, args] of [
      ['rename_note', { from: path, to: '/spaces/.orden/Notes/Overview' }],
      ['rename_note', { from: `${path}/Notes.md`, to: '/spaces/.orden/Notes/Notes.md' }],
      ['rename_note', { from: `${path}/Notes.md`, to: '/spaces/Disk/../Notes.md' }],
      ['remove_empty_folder', { path }],
      ['trash_item', { path, kind: 'folder' }],
    ] as const) {
      await expect(call(command, args)).rejects.toThrow('is not in a space')
    }
    expect(await keeps('Notes')).toEqual({ 'Notes.md': 'home' })
  })
})
describe('a file carried in from a folder', () => {
  test('goes byte for byte, words or not, a paper with its highlights, and comes back the same', async () => {
    const latin = new Uint8Array([0x43, 0x61, 0x66, 0xe9])
    const all = { 'Paper.pdf': latin, 'Paper.pdf.highlights.json': '[]', 'Old.md': latin }
    disk.fill('/spaces/Disk', all)
    const way = ['/spaces/Disk', await made('Plans'), await made('Other'), '/spaces/Disk']
    for (const [at, to] of way.slice(1).entries()) {
      for (const name of ['Paper.pdf', 'Old.md'])
        await call('rename_note', { from: `${way[at] ?? ''}/${name}`, to: `${to}/${name}` })
      for (const name of Object.keys(all))
        expect(await call('file_there', { path: `${way[at] ?? ''}/${name}` })).toBe(false)
      expect(await call('file_there', { path: `${to}/Paper.pdf.highlights.json` })).toBe(true)
    }
    expect(disk.files.get('/spaces/Disk/Paper.pdf')).toEqual(latin)
    expect(disk.files.get('/spaces/Disk/Old.md')).toEqual(latin)
    expect(disk.inside('/spaces/Disk')).toMatchObject({ 'Paper.pdf.highlights.json': '[]' })
  })
  test('is refused with its folder where a folder in that will not be read, and everything stays where it was', async () => {
    disk.fill('/spaces/Disk', { 'Work/Plan.md': 'ship it', 'Work/Deep/Far.md': 'far down' })
    disk.shut.add('/spaces/Disk/Work/Deep')
    await made('Plans')
    for (const command of ['rename_note', 'copy_path']) {
      const going = call(command, { from: '/spaces/Disk/Work', to: `${kept('Plans')}/Work` })
      await expect(going).rejects.toThrow('/spaces/Disk/Work/Deep could not be read')
    }
    expect(await keeps('Plans')).toEqual({})
    const all = { 'Plan.md': 'ship it', Deep: null, 'Deep/Far.md': 'far down' }
    expect(disk.inside('/spaces/Disk/Work')).toEqual(all)
  })
  test('is refused where a note of the same name, spelled another way, already lives', async () => {
    const [nfc, nfd] = ['Caf\u00e9.md', 'Cafe\u0301.md']
    disk.fill('/spaces/Disk', { [nfd]: 'from the folder' })
    await made('Plans')
    await put(`${kept('Plans')}/${nfc}`, 'kept here')
    for (const command of ['rename_note', 'copy_path']) {
      const going = call(command, { from: `/spaces/Disk/${nfd}`, to: `${kept('Plans')}/${nfd}` })
      await expect(going).rejects.toThrow('something already lives there')
    }
    expect(await keeps('Plans')).toEqual({ [nfc]: 'kept here' })
    expect(disk.inside('/spaces/Disk')).toEqual({ [nfd]: 'from the folder' })
  })
})
describe('a list Orden keeps beside its spaces that will not read (lxorb/orden-issues#2240)', () => {
  const odd = new Uint8Array([0xff, 0xfe, 0x00])
  const moved = async () => {
    disk.fill('/spaces/Notes', { 'Plan.md': 'ship it' })
    await convertAll(workspace('Notes').ws)
  }
  test('is not written over when a space is removed, and the space stays', async () => {
    await moved()
    for (const list of ['/spaces/.orden/.retired', '/spaces/.orden/Notes/.from']) {
      disk.put(list, odd)
      unmount(kept('Notes'))
      await call('list_spaces')
      await expect(call('trash_item', { path: kept('Notes'), kind: 'space' })).rejects.toThrow('will not read')
      expect(disk.files.get(list)).toBe(odd)
      expect(await keeps('Notes')).toEqual({ 'Plan.md': 'ship it' })
      disk.files.delete(list)
    }
  })
  test('once read is known, so the folder a space came from stays hidden and what was in it comes back to the space', async () => {
    disk.fill('/spaces/Notes', { 'Old.md': 'old' })
    await call('trash_item', { path: '/spaces/Notes/Old.md', kind: 'note' })
    await moved()
    disk.put('/spaces/.orden/Notes/.from', odd)
    expect(await call('list_spaces')).toEqual([{ name: 'Notes', path: kept('Notes') }])
    const [{ id } = { id: '' }] = await call<{ id: string }[]>('list_trash')
    expect(await call('restore_trash', { id })).toBe(`${kept('Notes')}/Old.md`)
    await call('rename_space', { from: kept('Notes'), name: 'Work' })
    expect(await call('list_spaces')).toEqual([{ name: 'Work', path: kept('Work') }])
  })
  test('puts nothing back from the trash while it cannot tell where that belongs', async () => {
    disk.fill('/spaces/Notes', { 'Old.md': 'old' })
    await call('trash_item', { path: '/spaces/Notes/Old.md', kind: 'note' })
    const [{ id } = { id: '' }] = await call<{ id: string }[]>('list_trash')
    await made('Notes')
    for (const again of [() => undefined, () => unmount(kept('Notes'))]) {
      disk.put('/spaces/.orden/Notes/.from', odd)
      again()
      await expect(call('restore_trash', { id })).rejects.toThrow('could not be put back')
      expect(await call('list_trash')).toMatchObject([{ id }])
    }
    disk.put('/spaces/.orden/Notes/.from', '/spaces/Notes')
    expect(await call('restore_trash', { id })).toBe(`${kept('Notes')}/Old.md`)
  })
  test('is heard when another window moves a folder in under a name this one has open', async () => {
    for (const listed of [true, false]) {
      await made('Notes')
      disk.fill('/spaces/Notes', { 'Plan.md': 'ship it' })
      disk.put('/spaces/.orden/Notes/.from', '/spaces/Notes')
      if (listed) expect(await call('list_spaces')).toEqual([{ name: 'Notes', path: kept('Notes') }])
      await call('trash_item', { path: kept('Notes'), kind: 'space' })
      expect(await call('list_spaces')).toEqual([])
      disk.clear()
      disk.put('/spaces', null)
    }
  })
  test('is never taken for empty, so no folder is moved in again', async () => {
    await moved()
    disk.put('/spaces/Other', null)
    for (const [list, words] of [
      ['/spaces/.orden/Notes/.from', '/spaces/Notes'],
      ['/spaces/.orden/.retired', ''],
    ] as const) {
      disk.put(list, odd)
      unmount(kept('Notes'))
      await expect(convertAll(workspace('Other').ws)).rejects.toThrow('will not read')
      disk.put(list, words)
    }
    const none = async (why: string) => {
      await expect(call('list_spaces')).rejects.toThrow(why)
      await expect(made('Notes')).rejects.toThrow(why)
      await expect(convertAll(workspace('Notes').ws)).rejects.toThrow(why)
    }
    const locked = failing((command, path) => command === 'read_tree' && path === '/spaces/.orden')
    await disk.during(locked, () => none('in use'))
    disk.shut.add('/spaces/.orden')
    await none('could not be read')
    disk.shut.clear()
  })
})
describe('a space written out as Markdown and folders', () => {
  test('is every file of a kept one, its inbox too, in a folder of its own, under names a disk can hold', async () => {
    const root = await made('Plans')
    await put(`${root}/Q1: costs/What? Now.md`, 'ship it')
    await put(`${root}/.Inbox.md`, '- [ ] eggs')
    await put(`${root}/CON.md`, 'device', { arrived: true })
    await overRead(call, 'write_bytes', { path: `${root}/cat.png`, base64: 'AQI=' })
    disk.put('/picked/Plans', null)
    expect(await exportSpaceTo(root, 'Plans', '/picked')).toBe('/picked/Plans 2')
    expect(disk.inside('/picked/Plans 2')).toEqual({
      'Q1： costs': null,
      'Q1： costs/What？ Now.md': 'ship it',
      '.Inbox.md': '- [ ] eggs',
      'ＣON.md': 'device',
      'cat.png': '\u0001\u0002',
    })
  })
  test('is the same whichever way the space is held: what is hidden and what is empty goes too, what an app or a system keeps does not', async () => {
    const mine = { '.dot.md': 'mine', '.pics/cat.png': 'cat', Empty: null, 'Work/Later': null, 'Plan.md': 'ship it' }
    const theirs = ['.git/HEAD', '.obsidian/app.json', '.orden/a.md', 'Work/.DS_Store', '.Plan.md.1-0.orden.tmp']
    const all = { ...mine, ...Object.fromEntries(theirs.map((path) => [path, 'theirs'])) }
    const root = await made('Kept')
    for (const [path, words] of Object.entries(all))
      if (words === null) await call('create_folder', { path: `${root}/${path}` })
      else await overRead(call, 'write_bytes', { path: `${root}/${path}`, base64: btoa(words) })
    disk.fill('/spaces/Disk', all)
    for (const [from, name] of [[root, 'Kept'] as const, ['/spaces/Disk', 'Disk'] as const])
      expect(disk.inside(await exportSpaceTo(from, name, '/picked'))).toEqual({ ...mine, '.pics': null, Work: null })
  })
  test('has the icon and cover of a note as front matter, bytes that are not words as they are, and nothing it is told to leave out (#1210, lxorb/orden-issues#1033)', async () => {
    const latin = new Uint8Array([0x43, 0x61, 0x66, 0xe9])
    const plain = { 'Bare.md': 'words\n', '.Inbox.md': '- [ ] eggs' }
    disk.fill('/spaces/Disk', { ...plain, 'Work/Plan.md': '# Plan\n', 'Old.md': latin, 'Diary/Day.md': 'what I felt' })
    const meta: Record<string, Record<string, string>> = {
      'Work/Plan.md': { icon: 'rocket', 'icon-color': 'red', cover: 'cat.png' },
      'Old.md': { icon: 'rocket' },
    }
    const metaOf = (path: string) => meta[path] ?? null
    await exportSpaceTo('/spaces/Disk', 'Disk', '/picked', metaOf, (path) => path.startsWith('Diary'))
    expect(disk.inside('/picked/Disk')).toEqual({
      ...plain,
      Work: null,
      'Work/Plan.md': '---\nicon: rocket\nicon-color: red\ncover: cat.png\n---\n# Plan\n',
      'Old.md': new TextDecoder().decode(latin),
    })
    expect(disk.files.get('/picked/Disk/Old.md')).toEqual(latin)
  })
  test('names the people its notes, canvases and pages mention, and says nobody’s id', async () => {
    const said = (mira: string) => ({
      'Ask.md': `Ask ${mira}`,
      'Board.canvas': `{"text":"${mira}"}`,
      'Pad.pages': mira,
    })
    disk.fill('/spaces/Disk', said('[@Mira](orden://person/ab-12)'))
    await exportSpaceTo('/spaces/Disk', 'Disk', '/picked')
    expect(disk.inside('/picked/Disk')).toEqual(said('@Mira'))
  })
  test('says which folder it could not read, once all the rest is written', async () => {
    disk.fill('/spaces/Disk', { 'Deep/Far.md': 'far down', 'Work/Plan.md': 'ship it' })
    disk.shut.add('/spaces/Disk/Deep')
    const going = exportSpaceTo('/spaces/Disk', 'Disk', '/picked')
    await expect(going).rejects.toThrow('/spaces/Disk/Deep could not be read')
    expect(disk.inside('/picked/Disk')).toEqual({ Deep: null, Work: null, 'Work/Plan.md': 'ship it' })
  })
  test.each([
    ['the path an agent named, with no dialog', () => Promise.resolve('/agent'), '/agent/Disk', 0],
    ['nowhere when the crate refused that path', () => Promise.resolve(null), null, 0],
    ['where the reader says in the dialog when no agent answered', undefined, '/shown/Disk', 1],
  ])('goes to %s (#1078)', async (_where, answer, into, shown) => {
    disk.fill('/spaces/Disk', { 'Plan.md': 'ship it' })
    const { opened } = dialogs
    const [metaOf, leftOut] = [() => null, () => false]
    expect(await exportSpace('/spaces/Disk', 'Disk', metaOf, leftOut, answer)).toBe(into)
    expect(dialogs.opened - opened).toBe(shown)
    expect(disk.files.size).toBe(into ? 2 : 1)
  })
})
describe('a kept space whose index', () => {
  test('cannot be read writes nothing and never reads as empty, tells of one that will not read again, and is whole once it reads', async () => {
    const whole = [indexOf(1, 'A.md'), indexOf(2, 'A.md', 'B.md')]
    const newer = new TextEncoder().encode(indexOf(2, 'A.md', 'Caf\u00e9.md'))
    const all: Record<string, { slots: (string | Uint8Array | null)[]; locked?: string; why?: string }> = {
      Newest: { slots: whole, locked: '1' },
      Older: { slots: whole, locked: '0' },
      Both: { slots: whole, locked: '01' },
      Torn: { slots: ['{"index":1,"gen":3,"pa', '{"index":1,"gen":4,"pa'], why: 'invariant broken' },
      Alone: { slots: ['{"index":1,"gen":1,"pa', null], why: 'invariant broken' },
      Later: { slots: [indexOf(1, 'A.md'), '{"index":3,"gen":2,"paths":{}}'], why: 'cannot be read' },
      Split: { slots: [indexOf(1, 'A.md'), newer.slice(0, newer.indexOf(0xc3) + 1)] },
    }
    for (const [name, { slots }] of Object.entries(all)) earlier(name, slots)
    const before = new Map(disk.files)
    const inUse = failing((command, path) => {
      const [, name = '', slot = 'none'] = /\/([^/]+)\/\.index\.(\d)\.json$/.exec(path) ?? []
      return command === 'read_file' && all[name]?.locked?.includes(slot) === true
    })
    const refused = async (name: string, why: string) => {
      await expect(put(`${kept(name)}/C.md`, 'c')).rejects.toThrow(why)
      await expect(call('read_tree', { root: kept(name) })).rejects.toThrow(why)
    }
    await disk.during(inUse, async () => {
      expect((await call<{ name: string }[]>('list_spaces')).map((one) => one.name)).toEqual(Object.keys(all).sort())
      for (const [name, { locked, why }] of Object.entries(all)) if (locked ?? why) await refused(name, why ?? 'in use')
    })
    for (const [name, { why }] of Object.entries(all)) if (why) await refused(name, why)
    brokeAsMeant('a kept space has an index this build can read')
    for (const [path, held] of before) if (!path.includes('/Split/')) expect(disk.files.get(path)).toEqual(held)
    for (const [name, { why, locked }] of Object.entries(all)) {
      if (why) continue
      await put(`${kept(name)}/C.md`, 'c')
      expect(await keeps(name)).toEqual({ 'A.md': 'a', ...(locked && { 'B.md': 'b' }), 'C.md': 'c' })
    }
  })
  test('reads again tells the person until then, and has every listener read it whole, at the latest when the person comes back to the window', async () => {
    const { hearInternal } = await (await import('../api')).keptMounts()
    const root = kept('Plans')
    earlier('Plans', [indexOf(1, 'A.md')])
    const inUse = failing((command, path) => command === 'read_file' && path.endsWith('.index.0.json'))
    const scans: boolean[] = []
    const stop = await disk.during(inUse, async () => {
      expect(await call('list_spaces')).toEqual([{ name: 'Plans', path: root }])
      expect(busy.trouble).toContain('Plans')
      const stop = hearInternal(root, (news) => scans.push(news.scan))
      await expect(call('read_tree', { root })).rejects.toThrow('in use')
      return stop
    })
    expect(scans).toEqual([])
    window.dispatchEvent(new Event('focus'))
    await vi.waitFor(() => expect(scans).toEqual([true]))
    const tree = await call<{ children: { name: string }[] }>('read_tree', { root })
    expect(tree.children.map((one) => one.name)).toEqual(['A.md'])
    stop?.()
  })
})
test('a kept space is read once for the index and the search between them, its notes a load at a time', async () => {
  const { internalInvoke, warmHere } = await import('../api')
  const root = await made('Read')
  for (const name of ['One', 'Two', 'Three']) await put(`${root}/${name}.md`, `see [[${name}]]`)
  disk.calls.length = 0
  const { notes } = await internalInvoke<{ notes: unknown[] }>('scan_links', { root })
  expect([notes.length, await warmHere(root)]).toMatchObject([3, { notes: 3, warm: true }])
  expect(disk.calls.map(({ command }) => command).filter((one) => /read|look/.test(one))).toEqual(['read_words'])
})
test('a file in a kept space that will not read for a moment is still there: nothing put onto its name writes over it', async () => {
  const root = await made('Plans')
  await put(`${root}/Plan.md`, 'plan')
  await put(`${root}/Goals.md`, 'goals')
  const paste = (bytes: Uint8Array) => call('save_asset', { notePath: `${root}/Plan.md`, name: 'photo.png', bytes })
  await paste(new Uint8Array([1, 2, 3]))
  const held = entries().map((path) => [path, disk.files.get(path)] as const)
  const inUse = failing((command, path) => /^read_(note|file)$/.test(command) && held.some(([one]) => one === path))
  await disk.during(inUse, async () => {
    await paste(new Uint8Array([9])).catch(() => undefined)
    await call('copy_path', { from: `${root}/Plan.md`, to: `${root}/Goals.md` }).catch(() => undefined)
  })
  expect(held).toHaveLength(3)
  for (const [path, bytes] of held) expect(disk.files.get(path)).toEqual(bytes)
  expect(await read(`${root}/Goals.md`)).toBe('goals')
})
describe('a folder moved in as a kept space', () => {
  const NOTES = { 'Plan.md': 'ship it', 'Work/Old.md': 'old' }
  const HELD = { ...NOTES, Work: null }
  const landing = (command: string, args: Args) => command === 'write_own' && String(args.path).includes('/.entries/')
  const backups = () => [...disk.dirs].filter((one) => /^\/spaces\/\.orden\/\.backups\/[^/]+$/.test(one))
  test('is copied whole, checked, with what changed meanwhile, and opened at its new root; the folder stays as it was', async () => {
    const same = {
      'Work/cat.png': '\u0001\u0002',
      Empty: null,
      '.Inbox.md': '- [ ] eggs',
      '.obsidian/app.json': '{}',
      '.obsidian/workspace.json': '{}',
    }
    const theirs = { '.obsidian/plugins.json': 'theirs', '.env': 'theirs' }
    disk.fill('/spaces/Notes', { ...same, ...theirs, ...NOTES, 'Gone.md': 'gone', Trip: 'a file', 'case.md': 'case' })
    const before = disk.inside('/spaces/Notes')
    const { ws, said } = workspace('Notes')
    ws.during = () => {
      for (const gone of ['Gone.md', 'Trip', 'case.md']) disk.files.delete(`/spaces/Notes/${gone}`)
      disk.fill('/spaces/Notes', { 'Plan.md': 'ship it today', 'Case.md': 'case', 'Trip/Day.md': 'a folder now' })
    }
    await convertAll(ws)
    const now = {
      ...same,
      ...HELD,
      'Plan.md': 'ship it today',
      'Case.md': 'case',
      Trip: null,
      'Trip/Day.md': 'a folder now',
    }
    expect(await keeps('Notes')).toEqual({ ...now, '.obsidian': null })
    expect(disk.inside('/spaces/Notes')).toEqual({ ...now, ...theirs, '.obsidian': null })
    expect(disk.inside(backups()[0] ?? '')).toEqual(before)
    expect(said).toEqual([`space /spaces/Notes -> ${kept('Notes')}`])
    expect(ws.spaces[0]?.root).toBe(kept('Notes'))
    expect(ws.held).toEqual(['/spaces/Notes'])
    const stamp = await call('file_stamp', { path: `${kept('Notes')}/.Inbox.md` })
    expect(stamp).toEqual({ modified: 1, created: 2, len: 10 })
    expect(await call('list_spaces')).toEqual([{ name: 'Notes', path: kept('Notes') }])
    await convertAll(ws)
    expect(said).toHaveLength(1)
    await call('trash_item', { path: kept('Notes'), kind: 'space' })
    expect(await call('list_spaces')).toEqual([])
  })
  test('is where what was deleted from it lay and goes back to (lxorb/orden-issues#3348)', async () => {
    disk.fill('/spaces/Notes', { ...NOTES, 'Work/Gone.md': 'gone' })
    disk.fill('/spaces/Other', { 'Gone.md': 'gone' })
    for (const path of ['/spaces/Notes/Work/Gone.md', '/spaces/Other/Gone.md'])
      await call('trash_item', { path, kind: 'note' })
    await convertAll(workspace('Notes').ws)
    const listed = await call<{ id: string; from: string }[]>('list_trash')
    expect(listed.map(({ from }) => from)).toEqual([`${kept('Notes')}/Work/Gone.md`, '/spaces/Other/Gone.md'])
    await put(`${kept('Notes')}/Work/Gone.md`, 'another')
    const back = [`${kept('Notes')}/Work/Gone 2.md`, '/spaces/Other/Gone.md']
    for (const [at, { id }] of listed.entries()) expect(await call('restore_trash', { id })).toBe(back[at])
    expect(await keeps('Notes')).toEqual({ ...HELD, 'Work/Gone.md': 'another', 'Work/Gone 2.md': 'gone' })
    expect(disk.inside('/spaces/Notes')).toEqual(HELD)
  })
  test('has what was deleted before it moved in the trash or in its place, at whatever step the app ends (lxorb/orden-issues#3410)', async () => {
    for (let steps = 0, left = -1; left < 0; steps += 1) {
      unmount(kept('Notes'))
      disk.clear()
      disk.fill('/spaces/Notes', { ...NOTES, 'Trip/Day.md': 'day', 'Trip/In/Map.pdf': 'map' })
      await call('trash_item', { path: '/spaces/Notes/Trip', kind: 'folder' })
      await convertAll(workspace('Notes').ws)
      const [{ id } = { id: '' }] = await call<{ id: string }[]>('list_trash')
      left = steps
      const ends = () => {
        if ((left -= 1) < 0) throw new Error('the app has ended')
      }
      const back = await disk.during(ends, () => call('restore_trash', { id }).catch(() => null))
      unmount(kept('Notes'))
      await call('list_spaces')
      await clearOwed()
      const TRIP = { Trip: null, 'Trip/Day.md': 'day', 'Trip/In': null, 'Trip/In/Map.pdf': 'map' }
      const listed = await call<{ id: string }[]>('list_trash')
      expect([back, listed.map((one) => one.id), await keeps('Notes')], `ended at step ${String(steps)}`).toEqual(
        back === null ? [null, [id], HELD] : [`${kept('Notes')}/Trip`, [], { ...HELD, ...TRIP }],
      )
      expect([disk.inside('/spaces/Notes'), disk.inside('/spaces/.orden/.work.gone')]).toEqual([HELD, {}])
      if (back !== null) continue
      expect(await call('restore_trash', { id })).toBe(`${kept('Notes')}/Trip`)
      expect([await keeps('Notes'), await call('list_trash')]).toEqual([{ ...HELD, ...TRIP }, []])
    }
  })
  test('gives back what was deleted from a folder that left for a folder on the disk, or came from one, where the tree shows it and over nothing (lxorb/orden-issues#3348)', async () => {
    const root = await made('Home')
    disk.fill('/spaces/Other', { 'Trip/Gone.md': 'from the disk', 'Trip/Stays.md': 'stays' })
    await put(`${root}/Work/Gone.md`, 'from Orden')
    await put(`${root}/Work/Stays.md`, 'stays')
    for (const path of [`${root}/Work/Gone.md`, '/spaces/Other/Trip/Gone.md'])
      await call('trash_item', { path, kind: 'note' })
    await call('rename_note', { from: `${root}/Work`, to: '/spaces/Other/Work' })
    await call('rename_note', { from: '/spaces/Other/Trip', to: `${root}/Trip` })
    await put(`${root}/Work/Gone.md`, 'another')
    for (const { id } of await call<{ id: string }[]>('list_trash')) await call('restore_trash', { id })
    expect(await keeps('Home')).toMatchObject({ 'Work/Gone.md': 'another', 'Work/Gone 2.md': 'from Orden' })
    expect(disk.inside('/spaces/Other')).toMatchObject({ 'Trip/Gone.md': 'from the disk' })
    const tree = (at: string) => call('read_tree', { root: at, options: { showHidden: false } })
    const shown = JSON.stringify([await tree(root), await tree('/spaces/Other')])
    for (const path of [`${root}/Work/Gone 2.md`, '/spaces/Other/Trip/Gone.md']) expect(shown).toContain(`"${path}"`)
  })
  test('has notes that read the same before and after, the addresses of their pictures too', async () => {
    const { readText } = await import('../../../platform/src/api')
    const hash = 'c3'.repeat(32)
    disk.fill('/spaces/Notes', { 'Plan.md': `![tram](assets/${hash}.png)\n` })
    const words = `![tram](https://orden.so/i/${hash}.png)\n`
    expect(await readText('/spaces/Notes/Plan.md')).toBe(words)
    await convertAll(workspace('Notes').ws)
    expect(await readText(`${kept('Notes')}/Plan.md`)).toBe(words)
  })
  test('has the words of a save sent once, and none of them read back (lxorb/orden-issues#3255)', async () => {
    const { look, readText, writeNoteOver } = await import('../../../platform/src/api')
    disk.fill('/spaces/Notes', { 'Plan.md': 'Old.\n' })
    await convertAll(workspace('Notes').ws)
    const path = `${kept('Notes')}/Plan.md`
    const was = wasOf(await look(path))
    disk.calls.length = 0
    await writeNoteOver(path, 'New.\n', was)
    expect(await readText(path)).toBe('New.\n')
    expect(disk.calls.map(({ command }) => command)).toEqual(['land_own', 'rewrite_own', 'land_own', 'delete_own'])
  })
  test('keeps names of every kind, under a free name where Orden already keeps a space of its own', async () => {
    const odd = ['Ünïcode café.md', '日本語/ノート.md', 'a #b%c&+.md', '😀 smile.md', 'Ω.pages']
    const all = Object.fromEntries(odd.map((name) => [name, name]))
    disk.fill('/spaces/Notes', all)
    disk.put(kept('Notes'), '')
    const { ws } = workspace('Notes')
    expect(await convertSpace(ws, 's0')).toBe(true)
    expect(ws.spaces).toEqual([{ id: 's0', name: 'Notes 2', root: kept('Notes 2') }])
    expect(await keeps('Notes 2')).toEqual({ ...all, 日本語: null })
    expect(await convertSpace(ws, 's0')).toBe(false)
  })
  test('leaves its old folder, and an import goes beside that name and beside a space whose folder is missing', async () => {
    const { addSpace } = await (await import('../../../workspace/src/api')).spaceChanges()
    const half = '/spaces/.orden/.import.orden.tmp/.import.orden.tmp'
    disk.fill('/spaces/Vault', { 'A.md': 'a' })
    disk.put('/spaces/U\u0308bung', null)
    const { ws } = workspace('Vault')
    expect(await convertSpace(ws, 's0')).toBe(true)
    await call('rename_space', { from: kept('Vault'), name: 'Diary' })
    holding('Trip', 'Vault 2')
    const holder = Object.assign(ws, { showSpace: () => Promise.resolve() }) as never
    for (const [wanted, given] of [
      ['Trip', 'Trip 2'],
      ['Vault', 'Vault 3'],
      ['\u00dcbung', '\u00dcbung 2'],
    ] as const) {
      await call('create_folder', { path: half })
      await put(`${half}/Plan.md`, 'ship it')
      expect(await addSpace(holder, wanted, half)).toMatchObject({ name: given, root: kept(given) })
      expect(await read(`${kept(given)}/Plan.md`)).toBe('ship it')
    }
  })
  test('never goes into the place of a space whose folder is missing or that was removed here, and neither does a new one', async () => {
    disk.fill('/spaces/Notes', NOTES)
    holding('Notes', 'Plans')
    const { ws } = workspace('Notes')
    expect(await convertSpace(ws, 's0')).toBe(true)
    expect(ws.spaces).toEqual([{ id: 's0', name: 'Notes 2', root: kept('Notes 2') }])
    expect(await made('plans')).toBe(kept('plans 2'))
  })
  test('is never reached by a rename, of a plain folder or of a kept space', async () => {
    disk.fill('/spaces/Notes', NOTES)
    const mine = await made('Mine')
    holding('Trip')
    for (const from of ['/spaces/Notes', mine])
      await expect(call('rename_space', { from, name: 'Trip?' })).rejects.toThrow('there is a space called Trip')
    expect(await call('list_spaces')).toEqual([
      { name: 'Mine', path: mine },
      { name: 'Notes', path: '/spaces/Notes' },
    ])
  })
  const spoilt = (spoil: (args: Args) => Args) => {
    let written = 0
    const before = (command: string, args: Args) => (landing(command, args) && ++written > 1 ? spoil(args) : args)
    return () => {
      disk.before = before
    }
  }
  const stopped = (command: string, ending: string) => () => {
    disk.before = (asked, args) => {
      if (asked === command && String(args.path ?? args.from).endsWith(ending)) throw new Error('in use')
    }
  }
  const full = () => {
    throw new Error('No space left on device')
  }
  test.each<[string, (ws: ReturnType<typeof workspace>['ws']) => void, number]>([
    ['the disk fills up halfway', spoilt(full), 2],
    ['a copy does not read back as it was', spoilt((args) => ({ ...args, bytes: Uint8Array.of(0) })), 2],
    ['a folder in it will not be read', () => disk.shut.add('/spaces/Notes/Work'), 2],
    [
      'a folder in it will not be read at the second look',
      (ws) => (ws.during = () => disk.shut.add('/spaces/Notes/Work')),
      0,
    ],
    ['its notes cannot be let go of', (ws) => (ws.during = full), 0],
    ['its backup is cut short', stopped('rename_note', '.part'), 2],
    ['its marker will not go', stopped('delete_own', '.converting'), 0],
  ])(
    'stays the folder, whole and listed, where %s, and goes on from what had landed once it can',
    async (_, spoil, left) => {
      disk.fill('/spaces/Notes', NOTES)
      const { ws, said } = workspace('Notes')
      spoil(ws)
      expect(await convertSpace(ws, 's0')).toBe(false)
      expect(said).toEqual([])
      expect(disk.inside('/spaces/Notes')).toEqual(HELD)
      disk.before = null
      disk.shut.clear()
      ws.during = null
      expect(await call('list_spaces')).toEqual([{ name: 'Notes', path: '/spaces/Notes' }])
      disk.calls.length = 0
      expect(await convertSpace(ws, 's0')).toBe(true)
      expect(disk.calls.filter(({ command, args }) => landing(command, args))).toHaveLength(left)
      expect(await keeps('Notes')).toEqual(HELD)
      expect(entries()).toHaveLength(2)
      expect(backups()).toHaveLength(1)
    },
  )
  test('starts again, over the backup it has, where what had landed cannot be read, and never takes two names that are one name here for one note', async () => {
    const all = { 'plan.md': 'one', 'Plan.md': 'two' }
    disk.fill('/spaces/Notes', all)
    earlier('Notes', ['{"index":1,"gen":1,"pa', null])
    disk.files.delete(kept('Notes'))
    disk.fill('/spaces/.orden/.backups/Notes earlier', all)
    disk.put('/spaces/.orden/Notes/.converting', '/spaces/Notes\n/spaces/.orden/.backups/Notes earlier\n')
    const { ws } = workspace('Notes')
    expect(await convertSpace(ws, 's0')).toBe(false)
    brokeAsMeant('a kept space has an index this build can read')
    expect(await call('list_spaces')).toEqual([{ name: 'Notes', path: '/spaces/Notes' }])
    expect(disk.inside('/spaces/Notes')).toEqual(all)
    disk.files.delete('/spaces/Notes/plan.md')
    expect(await convertSpace(ws, 's0')).toBe(true)
    expect(await keeps('Notes')).toEqual({ 'Plan.md': 'two' })
    expect(entries()).toHaveLength(1)
    expect(backups()).toEqual(['/spaces/.orden/.backups/Notes earlier'])
  })
  test('waits, and a kept one is written as an older Orden reads it, while that one may still have a record', async () => {
    disk.fill('/spaces/Notes', { 'Plan.md': 'ship it' })
    earlier('Old', [indexOf(1, 'A.md')])
    const { ws } = workspace('Notes')
    const written = () => [...disk.files.keys()].filter((path) => path.includes('/.index.'))
    await disk.during(
      failing((command) => command === 'start_without_former'),
      async () => {
        await convertAll(ws)
        await call('list_spaces')
        await put(`${kept('Old')}/B.md`, 'b')
      },
    )
    expect(disk.inside('/spaces/Notes')).toEqual({ 'Plan.md': 'ship it' })
    expect(written()).toEqual(['/spaces/.orden/Old/.index.0.json'])
    await convertAll(ws)
    await put(`${kept('Old')}/C.md`, 'c')
    expect(written().sort()).toEqual(['/spaces/.orden/Notes/.index.log', '/spaces/.orden/Old/.index.log'])
  })
  test('stays a folder when it shows nothing any more at the second look, as a drive that went does, and none is made of one that shows no file', async () => {
    disk.fill('/spaces/Notes', { 'Plan.md': 'ship it' })
    const { ws, said } = workspace('Notes')
    const { invoke } = disk
    ws.during = () => {
      disk.files.delete('/spaces/Notes/Plan.md')
      vi.spyOn(disk, 'invoke').mockImplementation((command, args) =>
        command === 'root_identity' ? Promise.resolve('mount point') : invoke(command, args),
      )
    }
    await convertAll(ws)
    vi.restoreAllMocks()
    ws.during = null
    disk.put('/spaces/Notes/Work', null)
    disk.calls.length = 0
    await convertAll(ws)
    expect(disk.calls.map((one) => one.command)).not.toContain('copy_path')
    expect([said, ws.spaces[0]?.root]).toEqual([[], '/spaces/Notes'])
  })
  test('cut short by a crash is never listed half made, and goes on from what had landed, once though two windows ask', async () => {
    const { InternalFolder } = await import('./folder')
    const { arrivingFrom, folderBytes } = await import('./bytes')
    const away = './convert?window=two'
    const other = (await import(away)) as typeof import('./convert')
    expect(other.convertAll).not.toBe(convertAll)
    const tram = `(assets/${'c3'.repeat(32)}.png)`
    disk.fill('/spaces/Notes', { ...NOTES, 'Gone.md': 'gone', 'Tram.md': `![tram]${tram}` })
    const [half, backup] = ['/spaces/.orden/Notes', '/spaces/.orden/.backups/Notes earlier']
    disk.put(backup, null)
    disk.put(`${half}/.entries/unnamed.md`, 'landed, but the crash came before the index')
    disk.put(`${half}/.converting`, `/spaces/Notes\n${backup}\n`)
    const world = {
      now: () => 1,
      key: () => crypto.randomUUID(),
      foldsCase: false,
      formerGoes: () => Promise.resolve(true),
    }
    const before = await InternalFolder.open(half, folderBytes(half), world)
    const take = (rest: string) => ({ rest, take: () => arrivingFrom(`/spaces/Notes/${rest}`) })
    await before.bring('', ['Plan.md', 'Work/Old.md', 'Gone.md', 'Tram.md'].map(take))
    before.close()
    disk.files.delete('/spaces/Notes/Gone.md')
    disk.put('/spaces/Notes/Work/Old.md', 'older')
    expect(await call('list_spaces')).toEqual([{ name: 'Notes', path: '/spaces/Notes' }])
    disk.calls.length = 0
    const [one, two] = [workspace('Notes'), workspace('Notes')]
    await Promise.all([convertAll(one.ws), convertAll(one.ws), other.convertAll(two.ws)])
    expect([...one.said, ...two.said]).toEqual([`space /spaces/Notes -> ${kept('Notes')}`])
    expect(busy.trouble).toBeNull()
    expect(disk.calls.filter(({ command, args }) => landing(command, args))).toHaveLength(1)
    const pictured = `![tram]${tram.replace('assets', 'https://orden.so/i')}`
    expect(await keeps('Notes')).toEqual({ ...HELD, 'Work/Old.md': 'older', 'Tram.md': pictured })
    expect(disk.has(`${half}/.converting`)).toBe(false)
    expect(await call('list_spaces')).toEqual([{ name: 'Notes', path: kept('Notes') }])
    expect(entries()).toHaveLength(3)
    expect(backups()).toEqual([backup])
  })
  test('waits while the note of whose half it is cannot be read, and makes no second one, but holds no other space up', async () => {
    disk.fill('/spaces/Notes 2', NOTES)
    disk.put(kept('Notes 2'), '')
    disk.fill('/spaces/Work', NOTES)
    const { ws } = workspace('Notes 2')
    ws.during = full
    expect(await convertSpace(ws, 's0')).toBe(false)
    ws.during = null
    stopped('look_note', '/Notes 3/.converting')()
    expect(await convertSpace(ws, 's0')).toBe(false)
    expect(await convertSpace(workspace('Work', 'Notes 2').ws, 's0')).toBe(true)
    disk.before = null
    expect(await convertSpace(ws, 's0')).toBe(true)
    expect(ws.spaces[0]?.root).toBe(kept('Notes 3'))
    expect(backups().filter((path) => path.includes('/Notes '))).toHaveLength(1)
  })
  test('is listed and not called a folder from the moment it is kept, whatever fails after', async () => {
    disk.fill('/spaces/Notes', NOTES)
    const { ws } = workspace('Notes')
    ws.loadTree = () => Promise.reject(new Error('in use'))
    busy.troubles.only()
    await convertAll(ws)
    expect(busy.trouble).toBeNull()
    expect(await call('list_spaces')).toEqual([{ name: 'Notes', path: kept('Notes') }])
  })
  test('has nothing written for it while it cannot be read whole: not there, one of Orden’s own that is not there, or shut in part', async () => {
    disk.fill('/spaces/Shut', { ...NOTES, 'Link/Far.md': 'far' })
    disk.shut.add('/spaces/Shut/Link')
    const { ws } = workspace('Away', 'Trip', 'Shut')
    ws.changeSpaces((all) => all.map((one) => (one.name === 'Trip' ? { ...one, root: kept('Trip') } : one)))
    const before = [disk.inside('/spaces'), ws.spaces]
    busy.troubles.only()
    await convertAll(ws)
    for (const { id } of ws.spaces) expect(await convertSpace(ws, id)).toBe(false)
    expect([disk.inside('/spaces'), ws.spaces]).toEqual(before)
    expect(busy.trouble).toBeNull()
  })
  test('that cannot be moved is told of once, and again only when the reason is another one', async () => {
    disk.fill('/spaces/Notes', NOTES)
    const starts = async () => {
      busy.troubles.only()
      await convertAll(workspace('Notes').ws)
      return busy.trouble?.includes('Notes') === true
    }
    stopped('rename_note', '.part')()
    expect([await starts(), await starts()]).toEqual([true, false])
    expect(await call('list_spaces')).toEqual([{ name: 'Notes', path: '/spaces/Notes' }])
    disk.before = failing((command, path) => command === 'write_own' && path.includes('/.entries/'))
    expect([await starts(), await starts()]).toEqual([true, false])
    disk.before = null
    expect(await starts()).toBe(false)
    expect(await keeps('Notes')).toEqual(HELD)
  })
  test('leaves no half behind once its folder has another name, but never takes a space with notes of its own for one', async () => {
    disk.fill('/spaces/Work', NOTES)
    for (const name of ['Notes', 'Mine']) {
      earlier(name, [indexOf(1, 'A.md')])
      disk.put(`/spaces/.orden/${name}/.converting`, `/spaces/${name}\n/spaces/.orden/.backups/${name}\n`)
    }
    disk.files.delete(kept('Notes'))
    expect(await convertSpace(workspace('Work').ws, 's0')).toBe(true)
    expect(disk.has('/spaces/.orden/Notes')).toBe(false)
    expect(disk.has('/spaces/.orden/Mine/.entries/A.md.k')).toBe(true)
  })
  test('writes its index once for some hundred files, not once a file', async () => {
    const all = Object.fromEntries(Array.from({ length: 510 }, (_, at) => [`${String(at)}.md`, String(at)]))
    disk.fill('/spaces/Big', all)
    const seen: [number, number][] = []
    const told = { progress: (done: number, total: number) => seen.push([done, total]), failed: () => undefined }
    expect(await convertSpace(workspace('Big').ws, 's0', told)).toBe(true)
    const indexed = ({ command, args }: { command: string; args: Args }) =>
      command === 'land_own' && (args.bytes as Uint8Array).length > 0
    expect(disk.calls.filter(indexed)).toHaveLength(2)
    expect([seen.length, seen.at(-1)]).toEqual([510, [510, 510]])
    expect(await keeps('Big')).toEqual(all)
  })
  test('shows how far it is while it goes, and says so when a space stays a folder', async () => {
    disk.fill('/spaces/Notes', NOTES)
    disk.fill('/spaces/Stuck', { 'Plan.md': 'stuck' })
    const shown: string[] = []
    const stuck = (command: string, args: Args) => {
      if (busy.told) shown.push(`${busy.label ?? ''} ${busy.told}`)
      if (command === 'land_own' && String(args.path).startsWith('/spaces/.orden/Stuck/')) full()
    }
    const { ws } = workspace('Notes', 'Stuck')
    await disk.during(stuck, () => convertAll(ws))
    expect(shown).toContain('Moving Notes into Orden’s storage 2 of 2')
    expect([busy.told, busy.active]).toEqual([null, false])
    expect(busy.trouble).toContain('Stuck')
    expect(busy.trouble).not.toContain('Notes,')
    expect(ws.spaces.map((one) => one.root)).toEqual([kept('Notes'), '/spaces/Stuck'])
  })
})
describe('the link index and the news of a kept space', async () => {
  const { outsideHearing, workspace } = await import('../../../workspace/src/api')
  const { links } = await import('../../../link-index/src/api')
  const { startup } = await import('../../../launch/src/api')
  void startup.shown()
  await import('../../../workspace-ports')
  const { heardNews } = await outsideHearing()
  const { hearInternal } = await (await import('../api')).keptMounts()
  const at = (name: string) => `${kept('Own')}/${name}`
  const [N, M] = [at('n.md'), at('m.md')]
  const queued: Parameters<typeof heardNews>[0][] = []
  let outside = 0
  const news = async () => {
    for (const one of queued.splice(0)) await heardNews(one)
  }
  const shows = () => links.held().map((one) => `${one.path} ${one.tags.join(' ')}`)
  beforeEach(async () => {
    const root = await made('Own')
    for (const name of ['n', 'a', 'in/keep']) await put(at(`${name}.md`), `#${name.at(-1)}\n`)
    workspace.tabs = []
    workspace.changeSpaces(() => [{ id: 'S', name: 'Own', root }])
    workspace.activeSpaceId = 'S'
    await workspace.loadTree()
    await links.build(root)
    queued.length = 0
    const unhear = hearInternal(root, (one) => queued.push({ root, ...one, gone: false }))
    const unfollow = workspace.fileOps.follow((op) => (outside += op.outside ? 1 : 0))
    return () => {
      unhear?.()
      unfollow()
      workspace.changeSpaces(() => [])
    }
  })
  test('news of what the app did itself is told, and changes nothing in the index', async () => {
    const acts = [
      () => workspace.moveMany([N, at('a.md')], at('in'), false, true),
      () => workspace.undoFileAction(),
      () => workspace.removeMany([N, at('a.md')], true),
      () => workspace.undoFileAction(),
    ]
    const owned: string[] = []
    links.hearOwn((_root, note) => owned.push(note.name))
    for (const [step, act] of acts.entries()) {
      await act()
      const [{ version }, before] = [links, shows()]
      outside = owned.length = 0
      await news()
      const told = step === 2 ? [] : ['a', 'n']
      expect([step, outside, [...new Set(owned)].sort()]).toEqual([step, told.length, told])
      expect([links.version, shows()]).toEqual([version, before])
    }
  })
  test.each([
    ['moved', () => workspace.rename(N, 'm.md'), M],
    ['came back', () => workspace.removeMany([N], true).then(() => workspace.undoFileAction()), N],
  ])('words another program put into a note that %s here are in the index', async (_how, act, path) => {
    await act()
    await put(path, '#x\n')
    await news()
    expect(shows()).toContain(`${path.slice(at('').length)} x`)
    await call('rename_note', { from: path, to: at('o.md') })
    await news()
    expect(shows().filter((one) => one.endsWith(' x'))).toEqual(['o.md x'])
  })
  test.each([
    ['#p', '#q'],
    ['#p a', '#p b'],
  ])(
    '%s written here and %s by another program in the same news, at the time the index guessed',
    async (mine, theirs) => {
      const { replaceInNotes } = await import('../../../workspace/src/api')
      const folder = mountOf(N)?.mount.folder
      if (!folder) throw new Error('not kept')
      const write = folder.write.bind(folder)
      const others: Promise<unknown>[] = []
      vi.spyOn(folder, 'write').mockImplementation((path, ...how) => {
        const own = write(path, ...how)
        if (path === 'n.md' && !others.length) others.push(write(path, `${theirs}\n`))
        return own
      })
      const saved = links.noteSaved.bind(links)
      vi.spyOn(links, 'noteSaved').mockImplementationOnce((...all) => {
        const time = vi.spyOn(Date, 'now').mockReturnValue(folder.atNow('n.md')?.modified ?? 0)
        saved(...all)
        time.mockRestore()
      })
      await replaceInNotes(workspace, [{ path: N, make: () => `${mine}\n` }])
      await Promise.all(others)
      const { version } = links
      await news()
      expect([await read(N), shows()]).toEqual([`${theirs}\n`, expect.arrayContaining([`n.md ${theirs.slice(1, 2)}`])])
      expect(links.version).toBeGreaterThan(version)
    },
  )
  test('words written each time the index asks about the note are new to it once their news comes', async () => {
    await workspace.removeMany([N], true)
    const folder = mountOf(N)?.mount.folder
    if (!folder) throw new Error('not kept')
    const [ask, follow] = [folder.at.bind(folder), links.follow.bind(links)]
    const words = ['w', 'x', 'y', 'z']
    let reading = false
    vi.spyOn(folder, 'at').mockImplementation(async (path) => {
      if (reading && path === 'n.md') {
        reading = false
        await put(N, `#n ${words.pop()}\n`)
        reading = true
      }
      return ask(path)
    })
    vi.spyOn(links, 'follow').mockImplementationOnce(async (...how) => {
      reading = true
      await follow(...how)
      reading = false
    })
    await workspace.undoFileAction()
    expect(words.length).toBeLessThan(4)
    const [now, { version }] = [String(await read(N)), links]
    const { size = 0, modified = 0 } = folder.atNow('n.md') ?? {}
    links.noteSaved(N, now, 'here', undefined, { size, mtime: modified })
    expect(links.version).toBeGreaterThan(version)
  })
})
