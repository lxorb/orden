import type { Bookmark } from '@orden/contracts'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { memoryStorage } from './disk'
import { withLook } from './look'

let ApiError: typeof import('../src/lib/accounts/src/client').ApiError
const fake = vi.hoisted(() => {
  interface Entry {
    name: string
    path: string
    is_dir: boolean
    modified: number
    created: number
    children: Entry[]
  }
  interface Note {
    id: string
    spaceId: string
    path: string
    content: string
    version: number
    seq: number
    deleted: boolean
  }
  interface Space {
    id: string
    name: string
    bookmarks?: Bookmark[]
    role?: 'owner' | 'write' | 'read'
  }
  const disk = new Map<string, string>()
  const remote = {
    spaces: [] as Space[],
    notes: [] as Note[],
    calls: [] as string[],
    local: [] as string[],
    deleted: [] as string[],
    lettingGo: [] as string[],
    seq: 0,
  }
  const rooms = new Set<string>()
  let inTheMiddle: (() => void) | null = null
  let onAsked: { command: string; path: string; then: () => void } | null = null
  const basename = (path: string) => path.split('/').pop() ?? path
  const parent = (path: string) => path.split('/').slice(0, -1).join('/') || '/'
  const under = (root: string) => [...disk.keys()].filter((one) => one.startsWith(`${root}/`)).sort()
  const entry = (path: string, is_dir: boolean): Entry => ({
    name: basename(path),
    path,
    is_dir,
    modified: 0,
    created: 0,
    children: [],
  })
  function tree(root: string): Entry {
    if (!under(root).length) throw new Error('root is not a directory')
    const folders = new Map([[root, entry(root, true)]])
    const folder = (path: string): Entry => {
      const found = folders.get(path) ?? entry(path, true)
      if (!folders.has(path)) {
        folders.set(path, found)
        folder(parent(path)).children.push(found)
      }
      return found
    }
    for (const path of under(root)) {
      const held = folder(parent(path))
      if (!basename(path).startsWith('.')) held.children.push(entry(path, false))
    }
    return folder(root)
  }
  const text = (value: unknown) => (typeof value === 'string' ? value : '')
  const read = (path: string) => {
    const held = disk.get(path)
    if (held === undefined) throw new Error(`no such file: ${path}`)
    return held
  }
  async function invoke<T>(command: string, args: Record<string, unknown> = {}): Promise<T> {
    const path = text(args.path)
    const asked = onAsked
    if (asked?.command === command && asked.path === path) {
      onAsked = null
      asked.then()
    }
    const answers: Record<string, () => unknown> = {
      list_spaces: () =>
        [...new Set([...disk.keys()].map((one) => `/${one.split('/')[1]}`))]
          .sort()
          .map((root) => ({ name: basename(root), path: root })),
      create_space: () => {
        disk.set(`/${text(args.name)}/.keep`, '')
        return { name: args.name, path: `/${text(args.name)}` }
      },
      root_identity: () => 'disk',
      file_there: () => disk.has(path),
      read_tree: () => tree(text(args.root)),
      read_note: () => read(path),
      read_file: () => new TextEncoder().encode(read(path)).buffer,
      write_note: () => void disk.set(path, text(args.content)),
      rename_note: () => {
        const [from, to] = [text(args.from), text(args.to)]
        const held = read(from)
        if (disk.has(to)) throw new Error(`${to} is already there`)
        disk.delete(from)
        disk.set(to, held)
      },
      list_snapshots: () => [],
    }
    if (/^(delete|trash)_/.test(command)) {
      remote.local.push(`${command} ${path}`)
      for (const key of [path, ...under(path)]) disk.delete(key)
      return { id: `trash-${path}` } as T
    }
    return answers[command]?.() as T
  }
  const wire = async (note: Note) => {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(note.content))
    const hash = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
    return { ...note, updatedAt: 0, size: note.content.length, hash }
  }
  const listed = (space: Space, position = 0) => ({
    bookmarks: [],
    role: 'owner',
    ...space,
    position,
    icon: null,
    shared: (space.role ?? 'owner') !== 'owner',
    notes: remote.notes.filter((note) => note.spaceId === space.id && !note.deleted).length,
    createdAt: 0,
    updatedAt: 0,
    blog: { enabled: false, subdomain: null, domain: null, title: null, note: null, dns: [] },
  })
  const found = (id: string) => remote.notes.find((one) => one.id === id)!
  const user = { id: 'u1', email: 'me@example.com', name: null, syncVersion: 1 }
  const ok = async () => ({ ok: true as const })
  const add = (spaceId: string, path: string, content: string) => {
    const note = { id: `n-${path}`, spaceId, path, content, version: 1, seq: ++remote.seq, deleted: false }
    remote.notes.push(note)
    return note
  }
  const change = (note: Note, to: Partial<Note>) =>
    Object.assign(note, to, { version: note.version + 1, seq: ++remote.seq })
  const called = (call: string) => void remote.calls.push(call)
  const api = {
    verifyCode: async () => ({ token: 'session', user }),
    me: async () => ({ user }),
    signOut: ok,
    usage: async () => ({ used: 0, limit: 1 }),
    listSpaces: async () => ({ spaces: remote.spaces.map(listed), deleted: remote.deleted }),
    createSpace: async (_token: string, name: string) => {
      called(`createSpace ${name}`)
      const space = { id: `s-${name}`, name }
      remote.spaces.push(space)
      return { space: listed(space, remote.spaces.length - 1) }
    },
    changes: async (_token: string, spaceId: string, since: number) => {
      const notes = remote.notes.filter((note) => note.spaceId === spaceId && note.seq > since)
      const page = {
        notes: await Promise.all(notes.map(wire)),
        cursor: Math.max(since, ...notes.map((note) => note.seq)),
        more: false,
      }
      const now = inTheMiddle
      inTheMiddle = null
      now?.()
      return page
    },
    readNote: async (_token: string, id: string) => ({ note: await wire(found(id)), content: found(id).content }),
    createNote: async (_token: string, spaceId: string, path: string, content: string) => {
      called(`createNote ${path}`)
      return { note: await wire(add(spaceId, path, content)) }
    },
    writeNote: async (_token: string, id: string, path: string, content: string, baseVersion: number) => {
      called(`writeNote ${path}`)
      const note = found(id)
      const now = { note: await wire(note), content: note.content }
      if (note.version !== baseVersion) throw new ApiError(409, 'this note changed elsewhere', now)
      return { note: await wire(change(note, { path, content })) }
    },
    saidAs: async () => null,
    deleteNote: async (_token: string, id: string) => {
      called(`deleteNote ${id}`)
      change(found(id), { deleted: true })
      return { ok: true as const }
    },
    deleteSpace: async (_token: string, id: string) => (called(`deleteSpace ${id}`), { ok: true }),
    leaveSpace: async (_token: string, id: string) => (called(`leaveSpace ${id}`), { ok: true }),
    reorderSpaces: ok,
    setSpaceIcon: async () => ({ space: listed(remote.spaces[0]!) }),
    renameSpace: async (_token: string, id: string, name: string) => {
      called(`renameSpace ${id} ${name}`)
      return { space: listed(remote.spaces[0]!) }
    },
    saveSpacePart: async (_token: string, id: string, part: string, body: { bookmarks: Bookmark[] }) => {
      called(`save ${part} ${id}`)
      remote.spaces.find((one) => one.id === id)!.bookmarks = body.bookmarks
      return { bookmarks: body.bookmarks }
    },
  }
  return {
    disk,
    remote,
    rooms,
    invoke,
    api,
    add,
    rewrite: (path: string, content: string) => change(found(`n-${path}`), { content }),
    rename: (path: string, to: string) =>
      change(
        remote.notes.find((one) => one.path === path)!,
        { path: to },
      ),
    meanwhile: (then: () => void) => (inTheMiddle = then),
    asked: (command: string, path: string, then: () => void) => (onAsked = { command, path, then }),
    reset() {
      disk.clear()
      rooms.clear()
      Object.assign(remote, { spaces: [], notes: [], calls: [], local: [], deleted: [], lettingGo: [], seq: 0 })
      inTheMiddle = null
      onAsked = null
    },
  }
})
vi.mock('../src/lib/platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/lib/platform/src/tauri')>()),
  invoke: withLook(fake.invoke),
}))
vi.mock('../src/lib/accounts/src/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/lib/accounts/src/client')>()),
  api: fake.api,
}))
vi.mock('../src/lib/collab/src/api', () => ({
  whoHere: () => ({ name: 'Here', accent: 'blue' }),
  rooms: {
    carries: (noteId: string) => fake.rooms.has(noteId),
    letGoUnreached: (noteId: string) => fake.remote.lettingGo.push(noteId),
    present: {},
  },
}))
vi.stubGlobal('localStorage', memoryStorage())
vi.stubGlobal('BroadcastChannel', undefined)
await import('../src/lib/workspace/src/api')
await import('../src/lib/sync-store/src/api')

const { remote, disk } = fake
let account: typeof import('../src/lib/accounts/src/account.svelte').account
let arriving: typeof import('../src/lib/accounts/src/api').arriving
let sync: typeof import('../src/lib/sync-store/src/api').sync
let workspace: typeof import('../src/lib/workspace/src/api').workspace
let windowed = false
beforeEach(async () => {
  fake.reset()
  vi.stubGlobal('localStorage', memoryStorage())
  vi.stubGlobal('BroadcastChannel', undefined)
  vi.resetModules()
  await import('../src/lib/sync-ports')
  ;({ ApiError } = await import('../src/lib/accounts/src/client'))
  ;({ account, arriving } = await import('../src/lib/accounts/src/api'))
  ;({ sync } = await import('../src/lib/sync-store/src/api'))
  const { workspace: fresh, acrossStarting } = await import('../src/lib/workspace/src/api')
  workspace = fresh
  await acrossStarting().then((one) => one.startAcross())
  vi.useFakeTimers({ shouldAdvanceTime: true })
})
afterEach(async () => {
  if (windowed) sync.stop()
  windowed = false
  vi.clearAllTimers()
  vi.useRealTimers()
  await vi.waitFor(() => expect(sync.passing).toBeFalsy(), 2000)
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.doUnmock('../src/lib/sync-client/src/api')
  vi.doUnmock('../src/lib/sync-client/src/runner.svelte')
})
const holdSpaces = (...spaces: { id: string; name: string; root: string }[]) => workspace.changeSpaces(() => spaces)
function inAWindow() {
  const listeners = { addEventListener: () => undefined, removeEventListener: () => undefined }
  vi.stubGlobal('document', { hidden: false, ...listeners })
  vi.stubGlobal('window', listeners)
  windowed = true
}
async function machineWithNotes() {
  disk.set('/Notes/Read me.md', '# Read me')
  holdSpaces({ id: 'local', name: 'Notes', root: '/Notes' })
  workspace.activeSpaceId = 'local'
  await workspace.loadTree()
  await workspace.open('/Notes/Read me.md')
}
function accountHolds(name: string, notes: Record<string, string>, role: 'owner' | 'write' | 'read' = 'owner') {
  remote.spaces.push({ id: `s-${name}`, name, role })
  for (const [path, text] of Object.entries(notes)) fake.add(`s-${name}`, path, text)
}
async function signIn() {
  account.form.email = 'me@example.com'
  expect(await account.form.verify('123456')).toBe(true)
}
function begun() {
  inAWindow()
  sync.start()
  vi.clearAllTimers()
}
async function inStep() {
  await signIn()
  account.settling.done()
  begun()
  await sync.pass()
}
async function passMuchLater() {
  const { RECONCILE_INTERVAL } = await import('../src/lib/platform/src/backoff')
  vi.setSystemTime(Date.now() + RECONCILE_INTERVAL + 1)
  await sync.pass()
}
const HELLO = '# Hello from the account'
const names = () => workspace.spaces.map((one) => one.name).sort()
const listedHere = () => workspace.tree?.children.map((entry) => entry.name)

describe('signing in on a machine that already holds notes', () => {
  test('sends nothing until the question about them is answered, then keeps both sides', async () => {
    await machineWithNotes()
    accountHolds('Account', { 'Hello.md': HELLO })
    await signIn()
    expect([account.signedIn, account.syncable, remote.calls]).toEqual([true, false, []])
    account.settling.done()
    expect(account.syncable).toBe(true)
    begun()
    await sync.pass()
    expect(remote.calls).toEqual(['createSpace Notes', 'createNote Read me.md'])
    expect([names(), disk.get('/Account/Hello.md')]).toEqual([['Account', 'Notes'], HELLO])
    expect([workspace.activeSpace?.name, workspace.active?.path]).toEqual(['Notes', '/Notes/Read me.md'])
  })
  test('asks that question too when the account does not answer', async () => {
    await machineWithNotes()
    vi.spyOn(fake.api, 'listSpaces').mockRejectedValue(new Error('offline'))
    await signIn()
    expect([account.signedIn, account.syncable]).toEqual([true, false])
  })
})
describe('what arrives from the account', () => {
  test('is shown at once, and so is what comes later', async () => {
    accountHolds('Account', { 'Hello.md': HELLO })
    await inStep()
    expect([workspace.activeSpace?.name, listedHere()]).toEqual(['Account', ['Hello.md']])
    fake.add('s-Account', 'Later.md', '# Later')
    await sync.pass()
    expect(listedHere()).toEqual(['Hello.md', 'Later.md'])
  })
  const typeAsTheFileIsRead = () =>
    fake.asked('write_note', '/Account/Hello.md', () =>
      fake.asked('read_note', '/Account/Hello.md', () =>
        workspace.documentAt('/Account/Hello.md')!.live.edit([{ from: 0, to: 0, insert: 'typed ' }], {
          userEvent: 'input',
        }),
      ),
    )
  test.each([
    ['a tab with nothing unsaved, whose room lets go first', () => undefined, `${HELLO}, again`, ['n-Hello.md']],
    ['a tab typed in as the file is read, beside those words', typeAsTheFileIsRead, `typed ${HELLO}, again`, null],
    ['no tab with unsaved words in it', () => workspace.active?.note.replace('unsaved'), 'unsaved', []],
  ])('goes into %s', async (_what, first, shown, letGo) => {
    accountHolds('Account', { 'Hello.md': HELLO })
    await inStep()
    await workspace.open('/Account/Hello.md')
    expect(workspace.active?.doc).toBe(HELLO)
    fake.rewrite('Hello.md', `${HELLO}, again`)
    first()
    await sync.pass()
    await vi.waitFor(() => expect(workspace.active?.doc).toBe(shown))
    if (letGo) expect(remote.lettingGo).toEqual(letGo)
  })
  test.each([[['A.md', 'B.md']], [['A.md', 'B.md', 'C.md']]])(
    'as notes that traded names, %j, leaves each open tab on its own note and tells the account nothing',
    async (held) => {
      accountHolds('Account', Object.fromEntries(held.map((name) => [name, `# ${name}`])))
      await inStep()
      for (const name of held) await workspace.open(`/Account/${name}`)
      const next = (at: number) => held[(at + 1) % held.length]!
      fake.rename(held[0]!, '.spare')
      for (let at = held.length - 1; at > 0; at -= 1) fake.rename(held[at]!, next(at))
      fake.rename('.spare', next(0))
      remote.calls = []
      await sync.pass()
      for (const [at, name] of held.entries()) {
        const tab = workspace.openNotes.find((one) => one.note.text === `# ${name}`)
        expect([tab?.path, disk.get(tab!.path)]).toEqual([`/Account/${next(at)}`, `# ${name}`])
      }
      expect(remote.calls).toEqual([])
    },
  )
  test('leaves a note whose room opened during the pass to the room', async () => {
    accountHolds('Account', { 'Hello.md': HELLO })
    await inStep()
    disk.set('/Account/Hello.md', `${HELLO}, typed`)
    fake.meanwhile(() => {
      fake.rooms.add('n-Hello.md')
      fake.rewrite('Hello.md', `${HELLO}, typed`)
    })
    await sync.pass()
    expect([listedHere(), remote.notes.map((one) => one.path), remote.calls]).toEqual([['Hello.md'], ['Hello.md'], []])
  })
})
describe('a space', () => {
  test('a pass cannot get through leaves the others their turn, and is said', async () => {
    accountHolds('Broken', { 'One.md': 'one' })
    accountHolds('Fine', { 'Two.md': 'two' })
    const { changes } = fake.api
    vi.spyOn(fake.api, 'changes').mockImplementation((token, spaceId, since) =>
      spaceId === 's-Broken' ? Promise.reject(new Error('it stopped')) : changes(token, spaceId, since),
    )
    await inStep()
    expect([disk.get('/Fine/Two.md'), sync.status, sync.lastError]).toEqual(['two', 'error', 'it stopped'])
  })
  test.each([
    ['deleted on another device', 'owner', ['s-Account']],
    ['no longer shared', 'write', []],
  ] as const)('%s leaves its folder in the trash here, with the words typed in it', async (_what, role, deleted) => {
    accountHolds('Account', { 'Hello.md': HELLO }, role)
    await inStep()
    disk.set('/Account/Hello.md', `${HELLO}, typed offline`)
    Object.assign(remote, { spaces: [], deleted, calls: [] })
    await passMuchLater()
    expect([workspace.spaces, remote.local, remote.calls]).toEqual([[], ['trash_item /Account'], []])
  })
  test('whose folder is gone is left alone rather than read as every note deleted', async () => {
    accountHolds('Account', { 'Hello.md': HELLO })
    await inStep()
    await fake.invoke('delete_space', { path: '/Account' })
    holdSpaces()
    await sync.first?.run()
    expect(remote.calls).toEqual([])
  })
  test('whose folder was renamed here keeps its one space on the account, under the new name', async () => {
    accountHolds('Account', { 'Hello.md': HELLO })
    await inStep()
    for (const [path, text] of [...disk]) {
      disk.delete(path)
      disk.set(path.replace('/Account/', '/Journal/'), text)
    }
    holdSpaces({ ...workspace.spaces[0]!, name: 'Journal', root: '/Journal' })
    await sync.first?.renamed('/Account', '/Journal', 'Journal')
    await sync.first?.run()
    expect(remote.calls).toEqual(['renameSpace s-Account Journal'])
    expect([sync.remoteIdFor('/Journal'), sync.remoteIdFor('/Account')]).toEqual(['s-Account', null])
  })
  test('the account has never seen is made once, though two passes are asked for at once', async () => {
    await machineWithNotes()
    await signIn()
    account.settling.done()
    const { createSpace } = fake.api
    vi.spyOn(fake.api, 'createSpace').mockImplementation(async (token, name) => {
      await new Promise((settle) => setTimeout(settle, 50))
      return createSpace(token, name)
    })
    begun()
    await Promise.all([sync.pass(), sync.pass()])
    await vi.waitFor(() => expect(sync.passing).toBe(false))
    await sync.pass()
    expect(remote.calls).toEqual(['createSpace Notes', 'createNote Read me.md'])
    expect(names()).toEqual(['Notes'])
  })
  test('shared to read is never written to, and keeps the bookmarks as the reader’s own', async () => {
    accountHolds('Theirs', { 'Plan.md': '# Their plan' }, 'read')
    await inStep()
    expect([names(), disk.get('/Theirs/Plan.md')]).toEqual([['Theirs'], '# Their plan'])
    disk.set('/Theirs/Mine.md', '# not mine to add')
    await workspace.loadTree()
    await sync.pass()
    expect(remote.calls).toEqual([])
    workspace.bookmarks.toggle({ kind: 'note', path: 'Plan.md', text: '' })
    await passMuchLater()
    expect(remote.calls).toEqual(['save bookmarks s-Theirs'])
  })
  test('shared to write is written to, past a note the account refuses, which is said, and is left rather than deleted', async () => {
    accountHolds('Theirs', { 'Plan.md': '# Their plan' }, 'write')
    await inStep()
    disk.set('/Theirs/A too big.md', '# refused')
    disk.set('/Theirs/Z.md', '# after it')
    await workspace.loadTree()
    const { createNote } = fake.api
    vi.spyOn(fake.api, 'createNote').mockImplementation((token, spaceId, path, content) =>
      path === 'A too big.md'
        ? Promise.reject(new ApiError(400, 'that note is too large', { error: 'that note is too large' }))
        : createNote(token, spaceId, path, content),
    )
    await sync.pass()
    expect([remote.calls, sync.status]).toEqual([['createNote Z.md'], 'idle'])
    const { unsynced } = await import('../src/lib/sync-client/src/unsynced.svelte')
    await vi.waitFor(() => expect(unsynced.now).toEqual(['A too big.md']))
    remote.calls = []
    const end = await sync.ending('/Theirs', 'write')
    end.owe()
    await end.tell()
    expect(remote.calls).toEqual(['leaveSpace s-Theirs'])
  })
  test('joins its bookmarks with the account’s once, then follows the account and offers what is added', async () => {
    const [tea, note, folder] = [
      { kind: 'search', path: '', text: 'tea' },
      { kind: 'note', path: 'Read me.md', text: '' },
      { kind: 'folder', path: 'Work', text: '' },
    ] as const
    await machineWithNotes()
    workspace.bookmarks.toggle(note)
    accountHolds('Notes', {})
    remote.spaces[0]!.bookmarks = [tea]
    await inStep()
    expect(workspace.bookmarks.of('/Notes')).toEqual([tea, note])
    expect(remote.spaces[0]!.bookmarks).toHaveLength(2)
    remote.spaces[0]!.bookmarks = []
    remote.calls = []
    await passMuchLater()
    expect([workspace.bookmarks.of('/Notes'), remote.calls]).toEqual([[], []])
    workspace.bookmarks.toggle(folder)
    await vi.waitFor(() => expect(remote.calls).toEqual(['save bookmarks s-Notes']))
  })
  test('has a hidden inbox that syncs, and one written on two devices apart keeps every task of both', async () => {
    accountHolds('Account', { '.Inbox.md': '- [ ] Call the bank\n' })
    await inStep()
    expect(disk.get('/Account/.Inbox.md')).toBe('- [ ] Call the bank\n')
    disk.set('/Account/.Inbox.md', '- [ ] Call the bank\n- [ ] Buy milk\n')
    fake.rewrite('.Inbox.md', '- [ ] Call the bank\n- [ ] Post the letter\n')
    await sync.pass()
    await sync.pass()
    const here = disk.get('/Account/.Inbox.md') ?? ''
    for (const task of ['Call the bank', 'Buy milk', 'Post the letter']) expect(here.split(task)).toHaveLength(2)
    expect(remote.notes).toMatchObject([{ path: '.Inbox.md', content: here, deleted: false }])
    expect([...disk.keys()].filter((path) => path.includes('Inbox'))).toEqual(['/Account/.Inbox.md'])
  })
})
test('sync is told of the folder pictures are kept in, which no list shows', async () => {
  const { needPort } = await import('@orden/contracts')
  disk.set('/Notes/a.md', '')
  disk.set('/Notes/assets/.keep', '')
  holdSpaces({ id: 'local', name: 'Notes', root: '/Notes' })
  workspace.activeSpaceId = 'local'
  await workspace.loadTree()
  expect(listedHere()).toEqual(['a.md'])
  expect(needPort('sync.workspace').tree?.children.map((one) => one.name)).toContain('assets')
})
describe('what this machine remembers of the account', () => {
  const remembered = (record: object) => localStorage.setItem('orden:mirrors', JSON.stringify(record))
  const kept = () =>
    JSON.parse(localStorage.getItem('orden:mirrors') ?? '{"mirrors":{}}') as {
      account?: string
      mirrors: Record<string, { cursor?: number; notes?: object; dropped?: boolean }>
    }
  async function started() {
    inAWindow()
    vi.useFakeTimers()
    await signIn()
    account.settling.done()
    sync.start()
  }
  const mirrors = { '/Notes': { spaceId: 's-Notes', root: '/Notes' } }
  test.each([
    ['is nothing to another account', { account: 'somebody-else', mirrors }, null],
    ['is kept from before there was an account beside it', mirrors, 's-Notes'],
  ])('%s', async (_what, record, found) => {
    remembered(record)
    await started()
    expect(sync.remoteIdFor('/Notes')).toBe(found)
  })
  test('stays that account’s when written down after it signed out', async () => {
    remembered({ account: 'u1', mirrors })
    await started()
    await account.signOut()
    await sync.first?.renamed('/Notes', '/Renamed', 'Renamed')
    expect([kept().account, Object.keys(kept().mirrors)]).toEqual(['u1', ['/Renamed']])
  })
  test('is found under the spelling this device gives the folder, and its notes come down', async () => {
    const [written, here] = ['/Cafe\u0301', '/Caf\u00e9']
    remembered({ account: 'u1', seen: true, mirrors: { [written]: { spaceId: 's-Caf\u00e9', root: written } } })
    disk.set(`${here}/.keep`, '')
    accountHolds('Caf\u00e9', { 'two.md': '# two' })
    holdSpaces({ id: 'local', name: 'Caf\u00e9', root: here })
    await started()
    expect([sync.remoteIdFor(here), sync.roleKept(here)]).toEqual(['s-Caf\u00e9', 'owner'])
    await sync.pass()
    expect([disk.get(`${here}/two.md`), remote.calls, Object.keys(kept().mirrors)]).toEqual(['# two', [], [here]])
  })
  test.each([
    [200, 'keeps the cursor and drops the note caches', { cursor: 1, notes: {}, dropped: true }],
    [0, 'is lost, and the pass still goes through', {}],
  ])('in a storage with room for %i characters %s', async (room, _what, left) => {
    accountHolds('Account', { 'Hello.md': HELLO })
    await signIn()
    account.settling.done()
    const storage = memoryStorage()
    const setItem = storage.setItem.bind(storage)
    storage.setItem = (key, value) => {
      if (value.length > room) throw new Error('QuotaExceededError')
      setItem(key, value)
    }
    vi.stubGlobal('localStorage', storage)
    begun()
    await sync.pass()
    const { cursor, notes, dropped } = kept().mirrors['/Account'] ?? {}
    expect({ cursor, notes, dropped }).toEqual(left)
    expect([sync.remoteIdFor('/Account'), sync.tracked('/Account/Hello.md')?.id]).toEqual(['s-Account', 'n-Hello.md'])
  })
})
describe('the loop', () => {
  test('starts at once, even with something saved in the same instant, and stops while a pass is in the air', async () => {
    accountHolds('Account', { 'Hello.md': HELLO })
    await inStep()
    inAWindow()
    vi.useFakeTimers()
    const { changes } = fake.api
    let release: () => void = () => undefined
    const held = new Promise<void>((resolve) => (release = resolve))
    const asked = vi.spyOn(fake.api, 'changes').mockImplementation(async (...args) => {
      await held
      return changes(...args)
    })
    sync.start()
    sync.nudge()
    await vi.advanceTimersByTimeAsync(0)
    await vi.waitFor(() => expect(asked).toHaveBeenCalledTimes(1))
    sync.stop()
    release()
    await vi.advanceTimersByTimeAsync(30 * 60 * 1000)
    expect([sync.status, asked.mock.calls.length]).toEqual(['off', 1])
  })
  test('says a pass that failed, lets anybody waiting in, and tries again', async () => {
    await machineWithNotes()
    await signIn()
    account.settling.done()
    inAWindow()
    const asked = vi.spyOn(fake.api, 'createSpace').mockRejectedValue(new Error('offline'))
    vi.useFakeTimers()
    sync.start()
    await vi.advanceTimersByTimeAsync(0)
    expect([asked.mock.calls.length, sync.status, sync.lastError]).toEqual([1, 'error', 'offline'])
    expect([arriving.showing, sync.passing]).toEqual([false, false])
    const { pollDelay } = await import('../src/lib/platform/src/backoff')
    await vi.advanceTimersByTimeAsync(pollDelay(1, false) + 1)
    expect(asked.mock.calls.length).toBeGreaterThan(1)
  })
  test.each([
    ['ends the session when the account says it is over', { error: 'sign in first' }, null],
    ['keeps the session when something in the way refused', null, 'session'],
  ])('%s', async (_what, body, token) => {
    accountHolds('Account', { 'Hello.md': HELLO })
    await inStep()
    inAWindow()
    vi.spyOn(fake.api, 'changes').mockRejectedValue(new ApiError(401, 'unauthorized', null))
    const me = vi.spyOn(fake.api, 'me')
    if (body) me.mockRejectedValue(new ApiError(401, 'sign in first', body))
    await sync.first?.run()
    await vi.waitFor(() => expect(me).toHaveBeenCalledTimes(1))
    await vi.waitFor(() => expect(account.token).toBe(token))
    expect(sync.status).not.toBe('error')
  })
})
describe('the second engine', () => {
  const quiet = { status: 'idle', lastError: null, lastSyncedAt: null, stop: () => Promise.resolve() }
  const engine = (runner: object) =>
    vi.doMock('../src/lib/sync-client/src/api', async (importOriginal) => ({
      ...(await importOriginal<object>()),
      runner,
    }))
  async function launched() {
    sync.start()
    void (await import('../src/lib/launch/src/api')).startup.shown()
  }
  test.each([
    ['the listing is in and this device made it', 'owner', true, 'session', 'owner', ['deleteSpace s-Plan']],
    ['its role is not known yet', null, false, 'session', null, []],
    ['the listing leaves it out and it was not this device’s', 'write', true, 'session', null, []],
    ['but not with the next session, which began meanwhile', 'owner', true, 'another-session', 'owner', []],
  ])('deletes a space let go of from the account when %s', async (_what, kept, listed, then, role, told) => {
    const { roleOf } = await import('../src/lib/sharing/src/sharing.svelte')
    await signIn()
    const forgotten: string[] = []
    let held: string | null = 's-Plan'
    const runner = {
      ...quiet,
      start: () => Promise.resolve(),
      remoteIdFor: () => held,
      roleKept: () => kept,
      forget: (root: string) => {
        forgotten.push(root)
        account.token = then
        return Promise.resolve()
      },
    }
    engine(runner)
    inAWindow()
    account.user = { ...account.user!, syncVersion: 2 }
    await launched()
    await vi.waitFor(() => expect(sync.engine).toBe(runner))
    Object.assign(account, { spaces: [], listed })
    remote.calls = []
    expect(roleOf('/Plan')).toBe(role)
    const end = await sync.ending('/Plan', roleOf('/Plan'))
    held = null
    end.owe()
    await end.tell()
    expect([forgotten, remote.calls]).toEqual([['/Plan'], told])
  })
  test.each([
    ['before the first starts', true, '1'],
    ['and nothing starts when the session ends before that', false, '2'],
  ])('is walked back from on an account gone back to the first, %s', async (_what, walks, version) => {
    let walked: (back: boolean) => void = () => undefined
    const walkBack = vi.fn(() => new Promise<boolean>((resolve) => (walked = resolve)))
    vi.doMock('../src/lib/sync-client/src/runner.svelte', () => ({ runner: { walkBack } }))
    inAWindow()
    accountHolds('Account', { 'Hello.md': HELLO })
    await signIn()
    account.settling.done()
    localStorage.setItem('orden:sync-version', '2')
    const asked = vi.spyOn(fake.api, 'listSpaces')
    await launched()
    await vi.waitFor(() => expect(walkBack).toHaveBeenCalledTimes(1), 5000)
    await vi.advanceTimersByTimeAsync(60_000)
    expect([sync.status, asked.mock.calls.length]).toEqual(['offline', 0])
    if (!walks) sync.stop()
    walked(walks)
    if (walks) await vi.waitFor(() => expect(asked).toHaveBeenCalled())
    else await vi.advanceTimersByTimeAsync(60_000)
    expect([localStorage.getItem('orden:sync-version'), asked.mock.calls.length > 0]).toEqual([version, walks])
  })
  test('leaves no pass of the first behind once it takes over', async () => {
    const runner = {
      ...quiet,
      start: vi.fn(() => Promise.resolve()),
      passNow: vi.fn(() => Promise.resolve(false)),
    }
    inAWindow()
    await machineWithNotes()
    await signIn()
    account.settling.done()
    sync.start()
    const passes = vi.spyOn(sync.first!, 'passNow')
    await vi.advanceTimersByTimeAsync(100)
    await vi.waitFor(() =>
      expect([passes.mock.calls.length > 0, sync.passing, sync.status]).toEqual([true, false, 'idle']),
    )
    engine(runner)
    account.user = { ...account.user!, syncVersion: 2 }
    const before = passes.mock.calls.length
    await launched()
    await vi.waitFor(() => expect(runner.start).toHaveBeenCalledTimes(1), 5000)
    await vi.advanceTimersByTimeAsync(300_000)
    expect([sync.first, passes.mock.calls.length, runner.passNow.mock.calls.length]).toEqual([null, before, 0])
  })
})
async function mirrored(
  notes: Record<string, string>,
  papers: Record<string, [words: string, modified: number]> = {},
  role: 'owner' | 'write' = 'owner',
) {
  const { sha256 } = await import('../src/lib/platform/src/bytes')
  const files: Record<string, object> = {}
  for (const [path, [words, modified]] of Object.entries(papers)) files[path] = { hash: await sha256(words), modified }
  const held: Record<string, object> = {}
  for (const [path, words] of Object.entries(notes))
    held[path] = { id: `n-${path}`, version: 1, hash: await sha256(words) }
  const mirrors = { '/Notes': { spaceId: 's-Notes', root: '/Notes', files, notes: held } }
  localStorage.setItem('orden:mirrors', JSON.stringify({ account: 'u1', mirrors }))
  accountHolds('Notes', {}, role)
  inAWindow()
  vi.useFakeTimers()
  await signIn()
  account.settling.done()
  sync.start()
  holdSpaces({ id: 'local', name: 'Notes', root: '/Notes' })
  workspace.activeSpaceId = 'local'
  await workspace.loadTree()
}
describe('what the account holds of a file', () => {
  const a = { 'a.md': '# a' }
  const work = { 'Work/a.md': '# a' }
  const paper = { 'Work/paper.pdf': '%PDF' }
  test.each<[string, string, boolean | null, Record<string, string>, Record<string, string>, ...unknown[]]>([
    ['delete_note', 'a.md', true, a, a],
    ['delete_note', 'a.md', true, { 'a.md': '# a\r\nb' }, { 'a.md': '# a\nb' }],
    ['trash_item', 'a.md', false, { 'a.md': '# a\nwritten offline' }, a],
    ['trash_item', 'a.md', true, a, a, {}, 'write'],
    ['trash_item', 'p.pdf', true, { 'p.pdf': '%PDF' }, {}, { 'p.pdf': ['%PDF', 0] }],
    ['trash_item', 'p.pdf', false, { 'p.pdf': '%PDF highlighted offline' }, {}, { 'p.pdf': ['%PDF', 1] }],
    ['delete_folder', 'Work', null, { ...work, 'Work/In/b.md': '# b' }, { ...work, 'Work/In/b.md': '# b' }],
    ['trash_item', 'Work', null, work, work, {}, 'write'],
    ['trash_item', 'Work', null, { 'Work/a.md': '# a\nwritten offline' }, work],
    ['trash_item', 'Work', null, { ...work, ...paper }, work, { 'Work/paper.pdf': ['%PDF', 0] }],
    ['trash_item', 'Work', null, { ...work, ...paper }, work, { 'Work/paper.pdf': ['%PDF before', 1] }],
    ['trash_item', 'Work', null, { ...work, 'Work/Pictures/cat.png': 'png' }, work],
  ])('decides that deleting it is %s: %s, held %s, of %j where the account has %j %j %s', async (...row) => {
    const [command, path, holds, files, notes, papers, role] = row
    for (const [name, words] of Object.entries(files)) disk.set(`/Notes/${name}`, words)
    await mirrored(notes, papers as never, role as never)
    if (holds !== null) expect(await sync.holds(`/Notes/${path}`)).toBe(holds)
    await workspace.remove(`/Notes/${path}`, holds === null)
    expect(remote.local).toEqual([`${command} /Notes/${path}`])
  })
  test('tells a note sync brought back from one of its name made again outside Orden (lxorb/orden-issues#2213)', async () => {
    disk.set('/Notes/kept.md', '# kept')
    disk.set('/Notes/again.md', '# made in Finder')
    await mirrored({ 'kept.md': '# kept', 'again.md': '# the old words' })
    expect([
      await sync.broughtBack('n-kept.md', '/Notes/kept.md'),
      await sync.broughtBack('another', '/Notes/kept.md'),
      await sync.broughtBack('n-again.md', '/Notes/again.md'),
    ]).toEqual([true, false, false])
  })
  test('is marked as deleted only when a person deletes or takes it out of the space, here or in another window, until it is back', async () => {
    const notes = { 'a.md': '# a', 'b.md': '# a', 'Work/c.md': '# a' }
    for (const name of Object.keys(notes)) disk.set(`/Notes/${name}`, '# a')
    await mirrored(notes)
    const about = { kind: 'file', root: '/Notes' } as const
    const removed = { op: 'removed', path: '/Notes/a.md', ...about } as const
    const out = { op: 'moved', from: '/Notes/Work', to: '/Other/Work', kind: 'folder', root: '/Notes' } as const
    const marked = () => {
      const { mirrors } = JSON.parse(localStorage.getItem('orden:mirrors') ?? '{}') as {
        mirrors: Record<string, { notes: Record<string, { removed?: true }> }>
      }
      return Object.entries(mirrors['/Notes']!.notes).flatMap(([path, one]) => (one.removed ? [path] : []))
    }
    sync.marked({ ...removed, heard: true, outside: true })
    sync.marked({ ...out, heard: true, outside: true })
    sync.marked({ op: 'moved', from: '/Notes/b.md', to: '/Notes/Work/b.md', ...about })
    expect(marked()).toEqual([])
    sync.marked({ ...removed, heard: true })
    sync.marked({ ...out, heard: true })
    expect(marked()).toEqual(['a.md', 'Work/c.md'])
    sync.marked({ op: 'created', path: '/Notes/a.md', ...about, outside: true })
    expect(marked()).toEqual(['Work/c.md'])
    sync.marked({ op: 'moved', from: '/Other/Work', to: '/Notes/Work', kind: 'folder', root: '/Other' })
    expect(marked()).toEqual([])
  })
})
