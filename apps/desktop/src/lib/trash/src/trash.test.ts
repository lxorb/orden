import { SpaceRoles } from '../../../../test/roles'
import { providePort, type SyncFileOp, WriteRefused } from '@orden/contracts'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/disk'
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
}
const text = (value: unknown) => (typeof value === 'string' ? value : '')
const notes = new Map<string, string>()
const unreadable = new Set<string>()
let deviceTrash: Entry[] = []
let landsAt: string | null = null
const lockedThen: unknown[] = []
let refusing = false
let homeless = false
function onlyTrashed(): Entry {
  const [entry] = deviceTrash
  if (!entry) throw new Error('nothing is in the device trash')
  return entry
}
let counter = 0
const calls: string[] = []
vi.mock('../../platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/tauri')>()),
  invoke: withLook((command: string, args?: Record<string, unknown>) => answered(command, args)),
}))
vi.mock('../../platform/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/api')>()),
  isDesktop: true,
  isNative: true,
  invoke: (command: string, args?: Record<string, unknown>) => answered(command, args),
}))
async function answered(command: string, args?: Record<string, unknown>): Promise<unknown> {
  {
    calls.push(command)
    const path = text(args?.path)
    switch (command) {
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
vi.mock('../../accounts/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../accounts/src/api')>()),
  api: {
    ...(await importOriginal<typeof import('../../accounts/src/api')>()).api,
    trash: async (_token: string, after?: string) => listed(after),
    restoreFolder: async (_token: string, id: string) => {
      apiCalls.push(`restoreFolder ${id}`)
      const path = remote.folders.find((one) => one.id === id)?.path ?? ''
      remote.folders = remote.folders.filter((one) => one.id !== id && one.within !== id)
      remote.notes = remote.notes.filter((one) => one.within !== id)
      return { folder: { id, spaceId: 'remote', path } }
    },
    purgeFolder: async (_token: string, id: string) => {
      apiCalls.push(`purgeFolder ${id}`)
      remote.folders = remote.folders.filter((one) => one.id !== id && one.within !== id)
      remote.notes = remote.notes.filter((one) => one.within !== id)
      return { ok: true }
    },
    restoreNote: async (_token: string, id: string) => {
      apiCalls.push(`restoreNote ${id}`)
      lockedThen.push(protection.ways('/space'))
      remote.notes = remote.notes.filter((one) => one.id !== id)
      return { note: remote.landsAt ? { path: remote.landsAt } : {} }
    },
    restoreSpace: async (_token: string, id: string) => {
      apiCalls.push(`restoreSpace ${id}`)
      remote.spaces = remote.spaces.filter((one) => one.id !== id)
      return { space: {} }
    },
    purgeNote: async (_token: string, id: string) => {
      apiCalls.push(`purgeNote ${id}`)
      remote.notes = remote.notes.filter((one) => one.id !== id)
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
vi.stubGlobal('localStorage', memoryStorage())
const { workspace } = await import('../../workspace/src/api')
const { account } = await import('../../accounts/src/api')
type RemoteSpace = import('../../accounts/src/api').RemoteSpace
const { trash } = await import('./trash.svelte')
const { prompt } = await import('../../ui-kit/src/api')
const { sync } = await import('../../sync-store/src/api')
const { keptAway } = await import('../../away/src/api')
const { protection } = await import('../../protect/src/api')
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
    await trash.load()
    expect(trash.items).toHaveLength(1)
    expect(trash.items[0]).toMatchObject({
      kind: 'note',
      name: 'Idea.md',
      source: 'device',
      detail: 'space',
    })
    const [item] = trash.items
    expect(item ? item.purgeAt - item.deletedAt : null).toBe(14 * DAY)
  })
  test('restoring brings the note back and empties the list', async () => {
    await workspace.remove('/space/Idea.md', false)
    await trash.load()
    const [only] = trash.items
    if (!only) throw new Error('the deleted note is not in the list')
    await trash.restore(only)
    expect(calls).toContain('restore_trash')
    expect(notes.get('/space/Idea.md')).toBe('restored')
    expect(trash.items).toEqual([])
  })
  test('a note is written back only inside a hold of the sync (lxorb/orden-issues#2615)', async () => {
    await workspace.remove('/space/Idea.md', false)
    await trash.load()
    const [only] = trash.items
    if (!only) throw new Error('the deleted note is not in the list')
    const held = vi.spyOn(workspace, 'puttingBack').mockResolvedValue()
    try {
      await trash.restore(only)
      expect(held).toHaveBeenCalledOnce()
      expect(calls).not.toContain('restore_trash')
    } finally {
      held.mockRestore()
    }
  })
  test('restoring into a space that became shared to read since is told so, and nothing comes back', async () => {
    await workspace.remove('/space/Idea.md', false)
    await trash.load()
    const [only] = trash.items
    if (!only) throw new Error('the deleted note is not in the list')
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
    await workspace.remove('/space/Idea.md', false)
    await trash.load()
    const [only] = trash.items
    if (!only) throw new Error('the deleted note is not in the list')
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
  test('a space goes to the device trash too', async () => {
    await workspace.deleteSpace('s')
    expect(calls).toContain('trash_item')
    expect(calls).not.toContain('delete_space')
    expect(onlyTrashed()).toMatchObject({ kind: 'space', from: '/space' })
  })
  test('a space put back beside a new one of its name keeps its id, its root told to the workspace', async () => {
    await workspace.deleteSpace('s')
    await trash.load()
    const [only] = trash.items
    if (!only) throw new Error('the deleted space is not in the list')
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
      await trash.load()
      const [only] = trash.items
      if (!only) throw new Error('the deleted space is not in the list')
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
    await trash.load()
    const [only] = trash.items
    if (!only) throw new Error('the deleted space is not in the list')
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
    expect(workspace.undoLabel).toBe('Undo deleting Idea')
  })
  test('purging takes it away for good rather than putting it back', async () => {
    await workspace.remove('/space/Idea.md', false)
    await trash.load()
    calls.length = 0
    const [only] = trash.items
    if (!only) throw new Error('the deleted note is not in the list')
    const asked = vi.spyOn(prompt, 'confirm').mockResolvedValue(true)
    await trash.purge(only)
    expect(asked).toHaveBeenCalledOnce()
    expect(asked.mock.calls[0]?.[0].title).toBe('Delete Idea forever?')
    expect(calls).toContain('purge_trash')
    expect(calls).not.toContain('restore_trash')
    expect(notes.has('/space/Idea.md')).toBe(false)
    expect(trash.items).toEqual([])
    asked.mockRestore()
  })
  test('purging asks first, and touches nothing when the answer is no', async () => {
    await workspace.remove('/space/Idea.md', false)
    await trash.load()
    calls.length = 0
    const [only] = trash.items
    if (!only) throw new Error('the deleted note is not in the list')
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
    await workspace.remove('/space/Idea.md', false)
    await trash.load()
    const [only] = trash.items
    if (!only) throw new Error('the deleted note is not in the list')
    deviceTrash = []
    await trash.restore(only)
    expect(trash.error).toBe('nothing to restore')
    expect(trash.busy).toBe(false)
    expect(trash.items).toEqual([])
  })
  test('a note of a space shared to be read is not put back', async () => {
    await workspace.remove('/space/Idea.md', false)
    await trash.load()
    const [only] = trash.items
    if (!only) throw new Error('the deleted note is not in the list')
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
  test('and one of a space that may be written is', async () => {
    await workspace.remove('/space/Idea.md', false)
    await trash.load()
    const [only] = trash.items
    if (!only) throw new Error('the deleted note is not in the list')
    expect(trash.restorable(only)).toBe(true)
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
  })
  test('signing out leaves only the device’s, and a list asked before writes nothing back', async () => {
    const at = Date.now() - 2 * DAY
    remote.spaces = [{ id: 's2', name: 'Old', deletedAt: at - DAY, purgeAt: at + 13 * DAY, notes: 3 }]
    deviceTrash = [{ id: 'd1', kind: 'note', name: 'Local.md', from: '/space/Local.md', trashedAt: at }]
    await trash.load()
    expect(trash.items.map((item) => item.id)).toEqual(['device:d1', 'space:s2'])
    const loading = trash.load()
    void account.signOut()
    await loading
    expect(trash.items.map((item) => item.id)).toEqual(['device:d1'])
  })
  test('the list is the account’s and the device’s, and reading it deletes no copy the device kept', async () => {
    const at = Date.now() - 2 * DAY
    remote.notes = [
      {
        id: 'n1',
        spaceId: 's',
        spaceName: 'Work',
        path: 'notes/Idea.md',
        deletedAt: at,
        purgeAt: at + 14 * DAY,
      },
    ]
    remote.spaces = [{ id: 's2', name: 'Old', deletedAt: at - DAY, purgeAt: at + 13 * DAY, notes: 3 }]
    deviceTrash = [
      {
        id: 'd1',
        kind: 'note',
        name: 'Local.md',
        from: '/space/Local.md',
        trashedAt: at - 2 * DAY,
      },
      { id: 'd2', kind: 'note', name: 'Idea.md', from: '/space/notes/Idea.md', trashedAt: at + 1000, arrived: true },
    ]
    vi.spyOn(sync, 'remoteIdFor').mockReturnValue('s')
    await trash.load()
    expect(trash.items.map((item) => [item.id, item.source, item.detail])).toEqual([
      ['device:d2', 'device', 'space / notes'],
      ['note:n1', 'account', 'Work / notes'],
      ['space:s2', 'account', '3 notes'],
      ['device:d1', 'device', 'space'],
    ])
  })
  test('names who deleted a note only when the account says somebody else did', async () => {
    const at = Date.now()
    const note = { spaceId: 's', spaceName: 'Team', deletedAt: at, purgeAt: at + 14 * DAY }
    remote.notes = [
      { ...note, id: 'n1', path: 'Plan.md', deletedBy: 'Lea' },
      { ...note, id: 'n2', path: 'Mine.md' },
    ]
    await trash.load()
    expect(trash.items.map((item) => [item.id, item.by ?? null])).toEqual([
      ['note:n1', 'Lea'],
      ['note:n2', null],
    ])
  })
  test('restoring and purging call the account', async () => {
    const at = Date.now()
    remote.notes = [
      {
        id: 'n1',
        spaceId: 's',
        spaceName: 'Work',
        path: 'Idea.md',
        deletedAt: at,
        purgeAt: at + 14 * DAY,
      },
    ]
    remote.spaces = [{ id: 's2', name: 'Old', deletedAt: at, purgeAt: at + 14 * DAY, notes: 0 }]
    await trash.load()
    await trash.restore(trash.items.find((item) => item.id === 'note:n1')!)
    await trash.restore(trash.items.find((item) => item.id === 'space:s2')!)
    expect(apiCalls).toEqual(['restoreNote n1', 'restoreSpace s2'])
    expect(trash.items).toEqual([])
  })
  test('a protected note the account put back is protected again', async () => {
    vi.spyOn(sync, 'tracked').mockImplementation(() =>
      calls.includes('delete_note') ? null : { id: 'n1', version: 1, hash: '' },
    )
    protection.set('/space', '/space/Idea.md', 'password')
    await workspace.remove('/space/Idea.md', false)
    expect(protection.own('/space', '/space/Idea.md')).toBeNull()
    const at = Date.now()
    remote.notes = [
      {
        id: 'n1',
        spaceId: 'remote',
        spaceName: 'space',
        path: 'Idea.md',
        deletedAt: at,
        purgeAt: at,
      },
    ]
    await trash.load()
    await trash.restore(trash.items.find((item) => item.id === 'note:n1')!)
    expect(protection.own('/space', '/space/Idea.md')?.way).toBe('password')
    expect(lockedThen).toEqual([{ 'Idea.md': 'password' }])
    protection.set('/space', '/space/Idea.md', null)
  })
  test('a protected note the account put back from a deleted folder is protected again', async () => {
    protection.set('/space', '/space/Private', 'password')
    await protection.gone('/space/Private', '/space')
    const at = Date.now()
    remote.notes = [
      {
        id: 'n2',
        spaceId: 'remote',
        spaceName: 'space',
        path: 'Private/Diary.md',
        deletedAt: at,
        purgeAt: at,
      },
    ]
    await trash.load()
    await trash.restore(trash.items.find((item) => item.id === 'note:n2')!)
    expect(protection.own('/space', '/space/Private')?.way).toBe('password')
    await protection.forget('/space')
  })
  test('a protected note the account puts back under another name is protected there', async () => {
    vi.spyOn(sync, 'tracked').mockImplementation(() =>
      calls.includes('delete_note') ? null : { id: 'n3', version: 1, hash: '' },
    )
    protection.set('/space', '/space/Idea.md', 'password')
    await workspace.remove('/space/Idea.md', false)
    const at = Date.now()
    remote.notes = [
      {
        id: 'n3',
        spaceId: 'remote',
        spaceName: 'space',
        path: 'Idea.md',
        deletedAt: at,
        purgeAt: at,
      },
    ]
    remote.landsAt = 'Idea 2.md'
    await trash.load()
    await trash.restore(trash.items.find((item) => item.id === 'note:n3')!)
    expect(protection.own('/space', '/space/Idea 2.md')?.way).toBe('password')
    await protection.forget('/space')
  })
  test('pictures and folders the account keeps are listed, and what went with a folder comes back with it', async () => {
    const at = Date.now()
    const kept = { spaceId: 'remote', spaceName: 'Work', deletedAt: at, purgeAt: at + 14 * DAY }
    remote.notes = [
      { ...kept, id: 'pic', path: 'Photo.png' },
      { ...kept, id: 'inner', path: 'Trip/Day/Inner.md', within: 'day' },
    ]
    remote.folders = [
      { ...kept, id: 'trip', path: 'Trip' },
      { ...kept, id: 'day', path: 'Trip/Day', within: 'trip' },
    ]
    await trash.load()
    expect(trash.items.map((item) => [item.id, item.kind, item.name, item.detail])).toEqual([
      ['note:pic', 'note', 'Photo.png', 'Work'],
      ['folder:trip', 'folder', 'Trip', 'Work'],
    ])
    await trash.restore(trash.items.find((item) => item.id === 'folder:trip')!)
    await trash.restore(trash.items.find((item) => item.id === 'note:pic')!)
    expect(apiCalls).toEqual(['restoreFolder trip', 'restoreNote pic'])
    expect(trash.items).toEqual([])
  })
  test('a folder purged goes from the account with what went with it', async () => {
    const at = Date.now()
    remote.folders = [{ id: 'trip', spaceId: 'remote', spaceName: 'Work', path: 'Trip', deletedAt: at, purgeAt: at }]
    await trash.load()
    vi.spyOn(prompt, 'confirm').mockResolvedValue(true)
    await trash.purge(trash.items[0]!)
    expect(apiCalls).toEqual(['purgeFolder trip'])
    expect(trash.items).toEqual([])
  })
  test('past one page the list goes on as asked, and a restore keeps as far as was read', async () => {
    const at = Date.now()
    remote.page = 2
    remote.notes = Array.from({ length: 5 }, (_, index) => ({
      id: `n${String(index)}`,
      spaceId: 'remote',
      spaceName: 'Work',
      path: `Note ${String(index)}.md`,
      deletedAt: at - index,
      purgeAt: at + 14 * DAY,
    }))
    await trash.load()
    expect(trash.items.map((item) => item.ref)).toEqual(['n0', 'n1'])
    expect(await trash.more()).toBe(true)
    expect(trash.items.map((item) => item.ref)).toEqual(['n0', 'n1', 'n2', 'n3'])
    await trash.restore(trash.items.find((item) => item.ref === 'n1')!)
    expect(trash.items.map((item) => item.ref)).toEqual(['n0', 'n2', 'n3', 'n4'])
    expect(trash.next).toBeNull()
    expect(await trash.more()).toBe(false)
  })
  test('a server that pages nothing leaves nothing more to ask for', async () => {
    const at = Date.now()
    remote.notes = [{ id: 'n1', spaceId: 's', spaceName: 'Work', path: 'Idea.md', deletedAt: at, purgeAt: at }]
    await trash.load()
    expect(trash.next).toBeNull()
    expect(await trash.more()).toBe(false)
    expect(trash.items.map((item) => item.id)).toEqual(['note:n1'])
  })
  test('purging a note asks the account to forget it', async () => {
    const at = Date.now()
    remote.notes = [{ id: 'n1', spaceId: 's', spaceName: 'Work', path: 'Idea.md', deletedAt: at, purgeAt: at }]
    await trash.load()
    const asked = vi.spyOn(prompt, 'confirm').mockResolvedValue(true)
    await trash.purge(trash.items.find((item) => item.id === 'note:n1')!)
    expect(apiCalls).toEqual(['purgeNote n1'])
    expect(trash.items).toEqual([])
    asked.mockRestore()
  })
  describe('emptying', () => {
    beforeEach(async () => {
      const at = Date.now()
      remote.notes = [{ id: 'n1', spaceId: 's', spaceName: 'Work', path: 'Idea.md', deletedAt: at, purgeAt: at }]
      deviceTrash = [{ id: 'd1', kind: 'note', name: 'Local.md', from: '/space/Local.md', trashedAt: at }]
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
