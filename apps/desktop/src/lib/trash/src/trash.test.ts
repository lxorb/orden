import { SpaceRoles } from '../../../../test/roles'
import { providePort, type SyncFileOp, WriteRefused } from '@orden/contracts'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { freshAnswer } from '../../../../test/disk'
import { withLook } from '../../../../test/look'
const readOnly = new SpaceRoles()

const DAY = 24 * 60 * 60 * 1000
interface Entry {
  id: string
  kind: string
  name: string
  from: string
  trashedAt: number
  arrived?: boolean
  of?: string
}
const text = (value: unknown) => (typeof value === 'string' ? value : '')
const notes = new Map<string, string>()
const unreadable = new Set<string>()
let deviceTrash: Entry[] = []
let landsAt: string | null = null
const lockedThen: unknown[] = []
let refusing = false
let homeless = false
let standing = ''
function onlyTrashed(): Entry {
  const [entry] = deviceTrash
  if (!entry) throw new Error('nothing is in the device trash')
  return entry
}
let counter = 0
const calls: string[] = []
vi.mock('../../platform/src/tauri', () => ({
  invoke: withLook((command: string, args?: Record<string, unknown>) => answered(command, args)),
}))
vi.mock('../../platform/src/api', () => ({
  isDesktop: true,
  isNative: true,
  invoke: (command: string, args?: Record<string, unknown>) => answered(command, args),
}))
async function answered(command: string, args?: Record<string, unknown>): Promise<unknown> {
  {
    calls.push(command)
    const path = text(args?.path)
    switch (command) {
      case 'file_there':
        return unreadable.has(path)
      case 'delete_note':
        if (unreadable.has(path) && args?.was !== 'none') return 'changed'
        notes.delete(path)
        return null
      case 'read_note':
        if (unreadable.has(path)) throw new Error(`stream did not contain valid UTF-8: ${path}`)
        return notes.get(path) ?? ''
      case 'snapshot_note':
      case 'write_note':
        if (command === 'write_note') notes.set(path, text(args?.content))
        return command === 'write_note' ? freshAnswer(args) : undefined
      case 'read_tree':
        if (text(args?.root) !== '/space') throw new Error('not a folder')
        return {
          name: 'space',
          path: '/space',
          is_dir: true,
          modified: 0,
          created: 0,
          children: [],
        }
      case 'list_spaces':
        return [{ name: 'space', path: '/space' }]
      case 'trash_item': {
        const entry = {
          id: `t${++counter}`,
          kind: String(args?.kind),
          name: path.split('/').pop() ?? path,
          from: path,
          trashedAt: Date.now(),
        }
        deviceTrash.push(entry)
        notes.delete(path)
        return entry
      }
      case 'path_exists':
        return path === standing
      case 'spaces_root':
        if (homeless) throw new Error('no folder for spaces')
        return '/home/me/Orden'
      case 'list_trash':
        return [...deviceTrash].sort((a, b) => b.trashedAt - a.trashedAt)
      case 'restore_trash': {
        lockedThen.push(protection.ways('/space'))
        const entry = deviceTrash.find((one) => one.id === args?.id)
        if (refusing) throw new WriteRefused(entry?.from ?? '', 'read')
        if (!entry) throw new Error('nothing to restore')
        deviceTrash = deviceTrash.filter((one) => one !== entry)
        notes.set(entry.from, 'restored')
        return landsAt ?? entry.from
      }
      case 'purge_trash':
        deviceTrash = deviceTrash.filter((one) => !(args?.ids as string[]).includes(one.id))
        return undefined
      case 'purge_trash_older_than': {
        const cutoff = Date.now() - Number(args?.age)
        deviceTrash = deviceTrash.filter((one) => one.trashedAt >= cutoff)
        return undefined
      }
      default:
        return undefined
    }
  }
}
interface RemoteEntry {
  id: string
  spaceId: string
  spaceName: string
  path: string
  deletedAt: number
  purgeAt: number
  deletedBy?: string
  within?: string
}
const remote = {
  landsAt: null as string | null,
  moreAfter: 0,
  page: Infinity,
  spaces: [] as { id: string; name: string; deletedAt: number; purgeAt: number; notes: number }[],
  notes: [] as RemoteEntry[],
  folders: [] as RemoteEntry[],
}
function listed(after?: string) {
  const all = [...remote.notes, ...remote.folders]
    .map((one) => ({ one, key: `${String(one.deletedAt).padStart(15, '0')}.${one.id}` }))
    .filter((row) => after === undefined || row.key < after)
    .sort((a, b) => (a.key < b.key ? 1 : -1))
  const page = all.slice(0, remote.page)
  const shown = new Set(page.map((row) => row.one))
  return {
    spaces: after === undefined ? remote.spaces : [],
    notes: remote.notes.filter((one) => shown.has(one)),
    folders: remote.folders.filter((one) => shown.has(one)),
    ...(all.length > page.length ? { next: page.at(-1)?.key } : {}),
  }
}
const apiCalls: string[] = []
function goes(kind: string, id: string) {
  if (kind === 'space') remote.spaces = remote.spaces.filter((one) => one.id !== id)
  if (kind === 'note') remote.notes = remote.notes.filter((one) => one.id !== id)
  if (kind !== 'folder') return
  remote.folders = remote.folders.filter((one) => one.id !== id && one.within !== id)
  remote.notes = remote.notes.filter((one) => one.within !== id)
}
vi.mock('../../accounts/src/api', async (importOriginal) => ({
  api: {
    ...(await importOriginal<typeof import('../../accounts/src/api')>()).api,
    trash: async (_token: string, after?: string) => listed(after),
    restore: async (_token: string, kind: string, id: string) => {
      apiCalls.push(`restore ${kind} ${id}`)
      const path = remote.folders.find((one) => one.id === id)?.path ?? ''
      if (kind === 'note') lockedThen.push(protection.ways('/space'))
      goes(kind, id)
      if (kind === 'folder') return { folder: { id, spaceId: 'remote', path } }
      return kind === 'note' ? { note: remote.landsAt ? { path: remote.landsAt } : {} } : { space: {} }
    },
    purge: async (_token: string, kind: string, id: string) => {
      apiCalls.push(`purge ${kind} ${id}`)
      goes(kind, id)
      return { ok: true }
    },
    emptyTrash: async () => {
      apiCalls.push('emptyTrash')
      if (remote.moreAfter > 0) {
        remote.moreAfter -= 1
        return { ok: true, more: true }
      }
      remote.notes = []
      remote.landsAt = null
      remote.spaces = []
      return { ok: true }
    },
    listSpaces: async () => ({ spaces: [], deleted: [] }),
    signOut: async () => ({ ok: true }),
  },
}))
const { workspace } = await import('../../workspace/src/api')
const { account, api } = await import('../../accounts/src/api')
type RemoteSpace = import('../../accounts/src/api').RemoteSpace
const { trash } = await import('./trash.svelte')
const { prompt } = await import('../../ui-kit/src/api')
const { sync } = await import('../../sync-store/src/api')
const { keptAway } = await import('../../away/src/api')
const { protection } = await import('../../protect/src/api')
async function onlyItem() {
  await trash.load()
  const [only] = trash.items
  if (!only || trash.items.length > 1) throw new Error('the list does not hold the one item')
  return only
}
async function deletedNote() {
  await workspace.remove('/space/Idea.md', false)
  return onlyItem()
}
const NOW = Date.now()
const away = (id: string, path: string, more: Partial<RemoteEntry> = {}): RemoteEntry => ({
  id,
  spaceId: 'remote',
  spaceName: 'Work',
  path,
  deletedAt: NOW,
  purgeAt: NOW + 14 * DAY,
  ...more,
})
const oldSpace = { id: 's2', name: 'Old', deletedAt: NOW - DAY, purgeAt: NOW + 13 * DAY, notes: 3 }
const local = { id: 'd1', kind: 'note', name: 'Local.md', from: '/space/Local.md', trashedAt: NOW }
const itemOf = (id: string) => trash.items.find((item) => item.id === id)!
beforeEach(() => {
  notes.clear()
  notes.set('/space/Idea.md', '# Idea')
  unreadable.clear()
  deviceTrash = []
  landsAt = null
  lockedThen.length = 0
  calls.length = 0
  apiCalls.length = 0
  remote.spaces = []
  remote.notes = []
  remote.folders = []
  remote.page = Infinity
  remote.landsAt = null
  remote.moreAfter = 0
  workspace.changeSpaces(() => [{ id: 's', name: 'space', root: '/space' }])
  workspace.activeSpaceId = 's'
  workspace.tabs = []
  workspace.undone.stack = []
  account.token = null
  account.user = null
  trash.forgetAccount()
  trash.items = []
  trash.loaded = false
  readOnly.clear()
})
afterEach(() => {
  workspace.tabs = []
})
describe('signed out', () => {
  test('a deleted note goes to the device trash and shows up in the list', async () => {
    await workspace.remove('/space/Idea.md', false)
    expect(calls).toContain('trash_item')
    expect(calls).not.toContain('delete_note')
    expect(notes.has('/space/Idea.md')).toBe(false)
    const item = await onlyItem()
    expect(item).toMatchObject({ kind: 'note', name: 'Idea.md', source: 'device', detail: 'space' })
    expect(item.purgeAt - item.deletedAt).toBe(14 * DAY)
  })
  test('restoring brings the note back and empties the list', async () => {
    const only = await deletedNote()
    await trash.restore(only)
    expect(calls).toContain('restore_trash')
    expect(notes.get('/space/Idea.md')).toBe('restored')
    expect(trash.items).toEqual([])
  })
  test('a note is written back only inside a hold of the sync (lxorb/orden-issues#2615)', async () => {
    const only = await deletedNote()
    const held = vi.spyOn(workspace, 'puttingBack').mockResolvedValue()
    try {
      await trash.restore(only)
      expect(held).toHaveBeenCalledOnce()
      expect(calls).not.toContain('restore_trash')
    } finally {
      held.mockRestore()
    }
  })
  test('a note comes back only once the move before it is over (lxorb/orden-issues#3332)', async () => {
    const only = await deletedNote()
    let moved: () => void = () => undefined
    const moving = new Promise<void>((over) => (moved = over))
    void workspace.undone.step(() => moving)
    const restoring = trash.restore(only)
    await vi.dynamicImportSettled()
    expect(calls).not.toContain('restore_trash')
    moved()
    await restoring
    expect(calls).toContain('restore_trash')
  })
  test('restoring into a space that became shared to read since is told so, and nothing comes back', async () => {
    const only = await deletedNote()
    const said: string[] = []
    const told = providePort('shell.notice', { say: (words: string) => said.push(words) })
    refusing = true
    try {
      await trash.restore(only)
    } finally {
      refusing = false
      told()
    }
    const { SHARED_TO_READ } = await import('../../platform/src/api')
    expect(said).toEqual([SHARED_TO_READ])
    expect(notes.has('/space/Idea.md')).toBe(false)
  })
  test('a protected note is protected again once it is put back, or the deletion undone', async () => {
    protection.set('/space', '/space/Idea.md', 'password')
    const only = await deletedNote()
    await trash.restore(only)
    expect(protection.own('/space', '/space/Idea.md')?.way).toBe('password')
    await workspace.remove('/space/Idea.md', false)
    await workspace.undoFileAction()
    expect(protection.own('/space', '/space/Idea.md')?.way).toBe('password')
    expect(lockedThen).toEqual([{ 'Idea.md': 'password' }, { 'Idea.md': 'password' }])
    protection.set('/space', '/space/Idea.md', null)
  })
  test('undoing the deletion restores from the trash rather than writing a copy', async () => {
    await workspace.remove('/space/Idea.md', false)
    calls.length = 0
    await workspace.undoFileAction()
    expect(calls).toContain('restore_trash')
    expect(calls).not.toContain('write_note')
    expect(deviceTrash).toEqual([])
  })
  test('a space put back beside a new one of its name keeps its id, its root told to the workspace', async () => {
    await workspace.deleteSpace('s')
    const only = await onlyItem()
    landsAt = '/space 2'
    const told = vi.spyOn(workspace, 'spaceCameBack').mockResolvedValue()
    await trash.restore(only)
    expect(told).toHaveBeenCalledWith('/space', '/space 2', only.ref)
    told.mockRestore()
  })
  test.each([
    [
      'kept by Orden',
      '.orden/Trip',
      '/home/me/Orden/.orden/Trip 2',
      '/home/me/Orden/.orden/Trip/Trip',
      '/home/me/Orden/.orden/Trip 2/Trip 2',
    ],
    ['a plain folder', 'Trip', '/home/me/Orden/Trip 2', '/home/me/Orden/Trip', '/home/me/Orden/Trip 2'],
  ])(
    'a space %s on the desktop is told to the workspace by its own root, before and after',
    async (_, from, lands, was, now) => {
      deviceTrash.push({ id: 'k1', kind: 'space', name: 'Trip', from, trashedAt: Date.now() })
      const only = await onlyItem()
      landsAt = lands
      const told = vi.spyOn(workspace, 'spaceCameBack').mockResolvedValue()
      const unburied = vi.spyOn(protection, 'unbury').mockResolvedValue()
      await trash.restore(only)
      expect(told).toHaveBeenCalledWith(was, now, 'k1')
      expect(unburied).toHaveBeenCalledWith('k1', now, '')
      told.mockRestore()
      unburied.mockRestore()
    },
  )
  test('a protected space is protected again once it is put back', async () => {
    protection.set('/space', '/space', 'password')
    protection.set('/space', '/space/Idea.md', 'device')
    await workspace.deleteSpace('s')
    const only = await onlyItem()
    await trash.restore(only)
    expect(protection.ways('/space')).toEqual({ '': 'password', 'Idea.md': 'device' })
    expect(lockedThen).toEqual([{ '': 'password', 'Idea.md': 'device' }])
    await protection.forget('/space')
  })
  test('undoing a deletion the trash no longer holds falls back to the snapshot', async () => {
    await workspace.remove('/space/Idea.md', false)
    deviceTrash = []
    calls.length = 0
    const told: SyncFileOp[] = []
    const deaf = workspace.fileOps.follow((op) => told.push(op))
    await workspace.undoFileAction()
    deaf()
    expect(calls).toContain('write_note')
    expect(notes.get('/space/Idea.md')).toBe('# Idea')
    expect(told).toMatchObject([{ op: 'created', path: '/space/Idea.md', back: expect.any(String) }])
    expect(workspace.undone.stack).toEqual([])
  })
  test('an undo that could not happen stays on the stack to be tried again', async () => {
    await workspace.remove('/space/Idea.md', false)
    deviceTrash = []
    const [action] = workspace.undone.stack
    if (action?.kind !== 'delete') throw new Error('the deletion was not recorded')
    action.content = ''
    await workspace.undoFileAction()
    expect(workspace.undone.stack).toHaveLength(1)
    expect(workspace.undone.label).toBe('Undo deleting Idea')
  })
  test('purging takes it away for good rather than putting it back', async () => {
    const only = await deletedNote()
    calls.length = 0
    const asked = vi.spyOn(prompt, 'confirm').mockResolvedValue(true)
    await trash.purge(only)
    expect(asked).toHaveBeenCalledOnce()
    expect(asked.mock.calls[0]?.[1].title).toBe('Delete Idea forever?')
    expect(calls).toContain('purge_trash')
    expect(calls).not.toContain('restore_trash')
    expect(notes.has('/space/Idea.md')).toBe(false)
    expect(trash.items).toEqual([])
    asked.mockRestore()
  })
  test('purging asks first, and touches nothing when the answer is no', async () => {
    const only = await deletedNote()
    calls.length = 0
    const asked = vi.spyOn(prompt, 'confirm').mockResolvedValue(false)
    await trash.purge(only)
    expect(calls).not.toContain('purge_trash')
    expect(trash.items).toHaveLength(1)
    asked.mockRestore()
  })
  test('says so when the folder of the spaces cannot be read, and lists nothing it cannot place', async () => {
    deviceTrash = [{ id: 't9', kind: 'note', name: 'Idea.md', from: 'space/Idea.md', trashedAt: Date.now() }]
    homeless = true
    await trash.load().finally(() => (homeless = false))
    expect([trash.error, trash.items]).toEqual(['Recently deleted could not be read', []])
  })
  test('a restore the disk refuses says so, and the list is read again', async () => {
    const only = await deletedNote()
    deviceTrash = []
    await trash.restore(only)
    expect(trash.error).toBe('nothing to restore')
    expect(trash.busy).toBe(false)
    expect(trash.items).toEqual([])
  })
  test('a note of a space shared to be read is not put back', async () => {
    const only = await deletedNote()
    readOnly.add('/space')
    calls.length = 0
    expect(trash.restorable(only)).toBe(false)
    await trash.restore(only)
    expect(calls).not.toContain('restore_trash')
    expect(notes.has('/space/Idea.md')).toBe(false)
    expect(trash.items).toHaveLength(1)
    const asked = vi.spyOn(prompt, 'confirm').mockResolvedValue(true)
    await trash.purge(only)
    expect(calls).toContain('purge_trash')
    expect(trash.items).toEqual([])
    asked.mockRestore()
  })
  test('even said the way the crate says it, from the notes folder', async () => {
    readOnly.add('/home/me/Orden/space')
    deviceTrash = [{ id: 't9', kind: 'note', name: 'Idea.md', from: 'space/Idea.md', trashedAt: Date.now() }]
    await trash.load()
    expect(trash.items.map((item) => [item.from, trash.restorable(item)])).toEqual([
      ['/home/me/Orden/space/Idea.md', false],
    ])
  })
  test('the sweep drops what is older than 14 days', async () => {
    await workspace.remove('/space/Idea.md', false)
    onlyTrashed().trashedAt = Date.now() - 15 * DAY
    await trash.load()
    expect(trash.items).toHaveLength(1)
    await trash.sweep()
    expect(trash.items).toEqual([])
  })
})
describe('signed in', () => {
  beforeEach(() => {
    account.token = 'token'
    account.user = { id: 'u', email: 'a@b.dev', name: null }
    vi.spyOn(sync, 'remoteIdFor').mockReturnValue('remote')
    account.spaces = [{ id: 'remote', role: 'owner' } as RemoteSpace]
    vi.spyOn(sync, 'holds').mockResolvedValue(true)
  })
  afterEach(() => {
    account.spaces = []
    vi.restoreAllMocks()
  })
  test('a deleted note another account left on this device is not in the list', async () => {
    deviceTrash = [
      { ...local, of: 'u' },
      { ...local, id: 'd2', of: 'another' },
    ]
    expect((await onlyItem()).id).toBe('device:d1')
  })
  test('deleting removes the local copy; the account keeps it', async () => {
    await workspace.remove('/space/Idea.md', false)
    expect(calls).toContain('delete_note')
    expect(calls).not.toContain('trash_item')
  })
  test('a note that would not read goes to the device trash instead', async () => {
    unreadable.add('/space/Idea.md')
    await workspace.remove('/space/Idea.md', false)
    expect(calls).not.toContain('delete_note')
    expect(onlyTrashed()).toMatchObject({ kind: 'note', from: '/space/Idea.md' })
    await workspace.undoFileAction()
    expect(deviceTrash).toEqual([])
  })
  test('a note this device keeps none of goes from the account, though its words would not come', async () => {
    unreadable.add('/space/Idea.md')
    keptAway.keep([{ id: 'n1', path: '/space/Idea.md', size: 4, modified: 1 }], () => Promise.resolve(false))
    await workspace.remove('/space/Idea.md', false)
    keptAway.clear()
    expect(calls).toContain('delete_note')
    expect(calls).not.toContain('trash_item')
    expect(notes.has('/space/Idea.md')).toBe(false)
  })
  test('signing out leaves only the device’s, and a list asked before writes nothing back', async () => {
    remote.spaces = [oldSpace]
    deviceTrash = [local]
    await trash.load()
    expect(trash.items.map((item) => item.id)).toEqual(['device:d1', 'space:s2'])
    const loading = trash.load()
    void account.signOut()
    await loading
    expect(trash.items.map((item) => item.id)).toEqual(['device:d1'])
  })
  test('the list is the account’s and the device’s, and reading it deletes no copy the device kept', async () => {
    remote.notes = [away('n1', 'notes/Idea.md')]
    remote.spaces = [oldSpace]
    deviceTrash = [
      { ...local, trashedAt: NOW - 2 * DAY },
      { ...local, id: 'd2', name: 'Idea.md', from: '/space/notes/Idea.md', trashedAt: NOW + 1000, arrived: true },
    ]
    await trash.load()
    expect(trash.items.map((item) => [item.id, item.source, item.detail])).toEqual([
      ['device:d2', 'device', 'space / notes'],
      ['note:n1', 'account', 'Work / notes'],
      ['space:s2', 'account', '3 notes'],
      ['device:d1', 'device', 'space'],
    ])
  })
  test('names who deleted a note only when the account says somebody else did', async () => {
    remote.notes = [away('n1', 'Plan.md', { deletedBy: 'Lea' }), away('n2', 'Mine.md')]
    await trash.load()
    expect(trash.items.map((item) => [item.id, item.by ?? null])).toEqual([
      ['note:n1', 'Lea'],
      ['note:n2', null],
    ])
  })
  test('restoring and purging call the account', async () => {
    remote.notes = [away('n1', 'Idea.md'), away('n2', 'Plan.md')]
    remote.folders = [away('trip', 'Trip')]
    remote.spaces = [oldSpace]
    await trash.load()
    await trash.restore(itemOf('note:n1'))
    await trash.restore(itemOf('space:s2'))
    vi.spyOn(prompt, 'confirm').mockResolvedValue(true)
    await trash.purge(itemOf('note:n2'))
    await trash.purge(itemOf('folder:trip'))
    expect(apiCalls).toEqual(['restore note n1', 'restore space s2', 'purge note n2', 'purge folder trip'])
    expect(trash.items).toEqual([])
  })
  test.each([
    ['', null, 'Idea.md'],
    [' under another name', 'Idea 2.md', 'Idea 2.md'],
  ])('a protected note the account put back%s is protected again', async (_, landsAt, name) => {
    vi.spyOn(sync, 'tracked').mockImplementation(() =>
      calls.includes('delete_note') ? null : { id: 'n1', version: 1, hash: '' },
    )
    protection.set('/space', '/space/Idea.md', 'password')
    await workspace.remove('/space/Idea.md', false)
    expect(protection.own('/space', '/space/Idea.md')).toBeNull()
    remote.notes = [away('n1', 'Idea.md')]
    remote.landsAt = landsAt
    await trash.load()
    await trash.restore(itemOf('note:n1'))
    expect(protection.ways('/space')).toEqual({ [name]: 'password' })
    expect(lockedThen).toEqual([{ 'Idea.md': 'password' }])
    await protection.forget('/space')
  })
  test('a note whose way back was not answered stays protected where it lands (lxorb/orden-issues#3004)', async () => {
    protection.set('/space', '/space/Idea.md', 'password')
    await protection.gone('/space/Idea.md', '/space')
    standing = '/space/Idea.md'
    remote.notes = [away('n1', 'Idea.md')]
    await trash.load()
    const unheard = vi.spyOn(api, 'restore').mockRejectedValue(new TypeError('Failed to fetch'))
    await trash.restore(itemOf('note:n1'))
    expect(trash.error).toBe('could not reach the server')
    expect(protection.ways('/space')).toEqual({ 'Idea 2.md': 'password' })
    unheard.mockResolvedValue(null)
    await trash.restore(itemOf('note:n1'))
    unheard.mockRestore()
    standing = ''
    expect(trash.error).toBeNull()
    expect(protection.ways('/space')).toEqual({ 'Idea 2.md': 'password' })
    await protection.forget('/space')
  })
  test('a protected note the account put back from a deleted folder is protected again', async () => {
    protection.set('/space', '/space/Private', 'password')
    await protection.gone('/space/Private', '/space')
    remote.notes = [away('n2', 'Private/Diary.md')]
    await trash.load()
    await trash.restore(itemOf('note:n2'))
    expect(protection.own('/space', '/space/Private')?.way).toBe('password')
    await protection.forget('/space')
  })
  test('pictures and folders the account keeps are listed, and what went with a folder comes back with it', async () => {
    remote.notes = [away('pic', 'Photo.png'), away('inner', 'Trip/Day/Inner.md', { within: 'day' })]
    remote.folders = [away('trip', 'Trip'), away('day', 'Trip/Day', { within: 'trip' })]
    await trash.load()
    expect(trash.items.map((item) => [item.id, item.kind, item.name, item.detail])).toEqual([
      ['note:pic', 'note', 'Photo.png', 'Work'],
      ['folder:trip', 'folder', 'Trip', 'Work'],
    ])
    await trash.restore(itemOf('folder:trip'))
    await trash.restore(itemOf('note:pic'))
    expect(apiCalls).toEqual(['restore folder trip', 'restore note pic'])
    expect(trash.items).toEqual([])
  })
  test('past one page the list goes on as asked, and a restore keeps as far as was read', async () => {
    remote.page = 2
    remote.notes = Array.from({ length: 5 }, (_, at) =>
      away(`n${String(at)}`, `Note ${String(at)}.md`, { deletedAt: NOW - at }),
    )
    await trash.load()
    expect(trash.items.map((item) => item.ref)).toEqual(['n0', 'n1'])
    expect(await trash.more()).toBe(true)
    expect(trash.items.map((item) => item.ref)).toEqual(['n0', 'n1', 'n2', 'n3'])
    await trash.restore(trash.items.find((item) => item.ref === 'n1')!)
    expect(trash.items.map((item) => item.ref)).toEqual(['n0', 'n2', 'n3', 'n4'])
    expect(trash.next).toBeNull()
    expect(await trash.more()).toBe(false)
  })
  describe('emptying', () => {
    beforeEach(async () => {
      remote.notes = [away('n1', 'Idea.md')]
      deviceTrash = [local]
      await trash.load()
      calls.length = 0
    })
    afterEach(() => {
      vi.restoreAllMocks()
    })
    test('takes the leftovers here and everything up there, once asked', async () => {
      vi.spyOn(prompt, 'confirm').mockResolvedValue(true)
      await trash.empty()
      expect(calls).toContain('purge_trash')
      expect(apiCalls).toEqual(['emptyTrash'])
      expect(trash.items).toEqual([])
    })
    test('deletes nothing when somebody else signs in while the question is open', async () => {
      const emptying = trash.empty()
      await account.signOut()
      account.token = 'next'
      account.user = { id: 'next', email: 'next@example.org', name: null }
      prompt.submit()
      await emptying
      expect([...calls, ...apiCalls].filter((one) => one.includes('rash'))).toEqual([])
    })
    test('asks the account again while it says more is left, as a big trash takes more than one go', async () => {
      vi.spyOn(prompt, 'confirm').mockResolvedValue(true)
      remote.moreAfter = 2
      await trash.empty()
      expect(apiCalls).toEqual(['emptyTrash', 'emptyTrash', 'emptyTrash'])
      expect(trash.items).toEqual([])
    })
    test('touches nothing when the question is answered no', async () => {
      vi.spyOn(prompt, 'confirm').mockResolvedValue(false)
      await trash.empty()
      expect(calls).not.toContain('purge_trash')
      expect(apiCalls).toEqual([])
      expect(trash.items).toHaveLength(2)
    })
  })
})
