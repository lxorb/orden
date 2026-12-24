import '../../no-workspace-ports'
import { conflictPath } from '@orden/markdown/paths'
import { needPort, providePort, workspaceView } from '@orden/contracts'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { tokenOf, withLook } from '../../../../test/look'
import { serveSyncStore } from '../../../../test/sync-store'
import type { Clash } from './conflicts'

const KEY = 'orden:sync-log'
const spaces = [{ id: 'work', name: 'Work', root: '/Work' }]
const tookIn: string[] = []
const reads: (string | null)[] = []
const disk = { full: false }
providePort('workspace.view', { ...workspaceView(), spaces })
providePort('sync.workspace', {
  ...needPort('sync.workspace'),
  wroteHere: (path) => {
    tookIn.push(path)
    return Promise.resolve()
  },
})
const invoked: { command: string; path: string }[] = []
vi.mock('../../platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/tauri')>()),
  invoke: withLook((command: string, args: Record<string, unknown>) => {
    const was = args.was as { token?: string } | 'none' | undefined
    if (command === 'write_note' && was !== undefined && was !== 'none') {
      const now = reads.length ? reads.shift() : 'what is here'
      if (now === null || now === undefined || was.token !== tokenOf(now)) return Promise.resolve('changed')
    }
    invoked.push({ command, path: String(args.path) })
    if (command === 'read_note' && reads.length) {
      const read = reads.shift()
      return read === null ? Promise.reject(new Error('stream did not contain valid UTF-8')) : Promise.resolve(read)
    }
    if (command === 'file_there') return Promise.resolve(true)
    if (command === 'write_note' && disk.full) return Promise.reject(new Error('the disk is full'))
    return Promise.resolve(command === 'read_note' ? 'what is here' : undefined)
  }),
}))
const { record } = await import('./record.svelte')
function memoryStorage(): Storage {
  const store = new Map<string, string>()
  return {
    get length() {
      return store.size
    },
    key: (index) => [...store.keys()][index] ?? null,
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => void store.set(key, value),
    removeItem: (key) => void store.delete(key),
    clear: () => store.clear(),
  }
}
vi.stubGlobal('localStorage', memoryStorage())
function aClash(path: string): Clash {
  return { path, id: 'note-id', version: 2, theirs: 'what the other device wrote', at: 1 }
}
function stored(): string {
  return localStorage.getItem(KEY) ?? ''
}
beforeEach(() => {
  localStorage.clear()
  invoked.length = 0
  tookIn.length = 0
  reads.length = 0
  disk.full = false
  record.restore()
})
function held(clashes: Clash[]) {
  localStorage.setItem(KEY, JSON.stringify({ clashes }))
  record.restore()
}
describe('a path read back out of storage', () => {
  test('is settled when a space holds it', async () => {
    held([aClash('/Work/Plan.md')])
    await record.settle(record.clashes[0]!, 'theirs')
    expect(invoked.filter(({ command }) => command !== 'read_note')).toEqual([
      { command: 'snapshot_note', path: '/Work/Plan.md' },
      { command: 'write_note', path: '/Work/Plan.md' },
    ])
    expect(invoked[0]).toEqual({ command: 'read_note', path: '/Work/Plan.md' })
    expect(record.clashes).toHaveLength(0)
  })
  test('and the note on screen becomes the copy that was chosen', async () => {
    held([aClash('/Work/Plan.md')])
    await record.settle(record.clashes[0]!, 'theirs')
    expect(tookIn).toEqual(['/Work/Plan.md'])
  })
  test('and touches nothing when no space does', async () => {
    held([aClash('/Users/me/Downloads/theirs.md')])
    await record.settle(record.clashes[0]!, 'theirs')
    expect(invoked).toEqual([])
    expect(record.clashes).toHaveLength(0)
  })
  test('nor when it climbs back out of the space it names', async () => {
    held([aClash('/Work/../../etc/passwd')])
    await record.settle(record.clashes[0]!, 'both')
    expect(invoked).toEqual([])
    expect(record.clashes).toHaveLength(0)
  })
})
describe('a note waiting to be settled', () => {
  const moved = (from: string, to: string, kind: 'file' | 'folder' = 'file') =>
    record.follow({ op: 'moved', from, to, kind, root: '/Work' })
  test('is held under its new name once it is renamed', () => {
    held([aClash('/Work/Plan.md')])
    moved('/Work/Plan.md', '/Work/Goals.md')
    expect(record.clashes.map((one) => one.path)).toEqual(['/Work/Goals.md'])
    expect(record.held).toEqual(new Set(['/Work/Goals.md']))
  })
  test('and goes with the folder it is in', () => {
    held([aClash('/Work/Old/Plan.md'), aClash('/Work/Oldish.md')])
    moved('/Work/Old', '/Work/New', 'folder')
    expect(record.clashes.map((one) => one.path)).toEqual(['/Work/New/Plan.md', '/Work/Oldish.md'])
  })
  test('and is let go of when its note is deleted here', () => {
    held([aClash('/Work/Plan.md')])
    record.follow({ op: 'removed', path: '/Work/Plan.md', kind: 'file', root: '/Work' })
    expect(record.clashes).toEqual([])
  })
  test('is settled where its note is now, found by its id', async () => {
    held([aClash('/Work/Plan.md')])
    const decided = vi.fn()
    const stop = serveSyncStore({ pathOf: () => '/Work/Goals.md', idOf: () => 'another-id', decided })
    await record.settle(record.clashes[0]!, 'theirs')
    stop()
    expect(decided.mock.calls).toEqual([['note-id', 2]])
    expect(invoked.map((one) => one.path)).not.toContain('/Work/Plan.md')
    expect(invoked).toContainEqual({ command: 'write_note', path: '/Work/Goals.md' })
  })
  test('is settled where it followed its file when the record is behind', async () => {
    held([aClash('/Work/Goals.md')])
    const told: string[] = []
    const stop = serveSyncStore({
      pathOf: () => '/Work/Plan.md',
      idOf: () => null,
      moved: (from, to) => void told.push(`${from} ${to}`),
    })
    await record.settle(record.clashes[0]!, 'theirs')
    stop()
    expect(invoked).toContainEqual({ command: 'write_note', path: '/Work/Goals.md' })
    expect(invoked).not.toContainEqual({ command: 'write_note', path: '/Work/Plan.md' })
    expect(told).toEqual(['/Work/Plan.md /Work/Goals.md'])
  })
  test('never writes over another note that has its old name by now', async () => {
    held([aClash('/Work/Plan.md')])
    const stop = serveSyncStore({ pathOf: () => null, idOf: () => 'another-id' })
    await record.settle(record.clashes[0]!, 'theirs')
    stop()
    expect(invoked).not.toContainEqual({ command: 'write_note', path: '/Work/Plan.md' })
    expect(invoked).toContainEqual({ command: 'write_note', path: conflictPath('/Work/Plan.md') })
    expect(record.clashes).toEqual([])
  })
})
describe('taking the other copy', () => {
  test('leaves the note waiting when it changed after it was read, and does not throw', async () => {
    held([aClash('/Work/Plan.md')])
    reads.push('what is here', 'typed meanwhile')
    await record.settle(record.clashes[0]!, 'theirs')
    expect(invoked.map((one) => one.command)).not.toContain('write_note')
    expect(record.clashes).toHaveLength(1)
    expect(tookIn).toEqual([])
  })
  test('leaves the note waiting when the disk would not take it, and does not throw', async () => {
    held([aClash('/Work/Plan.md')])
    disk.full = true
    await record.settle(record.clashes[0]!, 'theirs')
    expect(record.clashes).toHaveLength(1)
    expect(tookIn).toEqual([])
  })
  test('leaves the note waiting, and its file where it is, when a file that would not read reads by the time it is put in the bin', async () => {
    held([aClash('/Work/Plan.md')])
    reads.push(null, 'typed meanwhile')
    await record.settle(record.clashes[0]!, 'theirs')
    expect(invoked.map((one) => one.command)).not.toContain('trash_item')
    expect(record.clashes).toHaveLength(1)
  })
  test('still throws what is not a refused write', async () => {
    held([aClash('/Work/Plan.md')])
    const stop = serveSyncStore({
      pathOf: () => {
        throw new Error('the record of notes broke')
      },
    })
    await expect(record.settle(record.clashes[0]!, 'theirs')).rejects.toThrow('the record of notes broke')
    stop()
  })
})
describe('keeping both', () => {
  test('writes the other copy beside the note as a new file, and nothing else', async () => {
    held([aClash('/Work/Plan.md')])
    await record.settle(record.clashes[0]!, 'both')
    expect(invoked).toEqual([
      { command: 'create_folder', path: '/Work' },
      { command: 'write_note', path: conflictPath('/Work/Plan.md') },
    ])
  })
  test('of a web page is one file, and the page on screen becomes it', async () => {
    const page = '[InternetShortcut]\r\nURL=https://example.com/\r\n'
    reads.push(page, page)
    held([{ ...aClash('/Work/Site.url'), theirs: `${page}Title=There\r\n` }])
    await record.settle(record.clashes[0]!, 'both')
    expect(new Set(invoked.map((one) => one.path))).toEqual(new Set(['/Work/Site.url']))
    expect(invoked.at(-1)?.command).toBe('write_note')
    expect(tookIn).toEqual(['/Work/Site.url'])
  })
})
describe('a note asked about again', () => {
  test('holds the newest of the other copy', () => {
    record.clash(aClash('/Work/Plan.md'))
    record.clash({ ...aClash('/Work/Plan.md'), version: 3, theirs: 'and more', at: 2 })
    expect(record.clashes).toEqual([{ ...aClash('/Work/Plan.md'), version: 3, theirs: 'and more', at: 2 }])
  })
  test('and is the same question under another name', () => {
    record.clash(aClash('/Work/Plan.md'))
    record.clash({ ...aClash('/Work/Goals.md'), version: 3, theirs: 'and more' })
    expect(record.clashes.map((one) => [one.path, one.theirs])).toEqual([['/Work/Goals.md', 'and more']])
  })
})
describe('two windows at once', () => {
  const kept = () => (JSON.parse(stored()) as { clashes: Clash[] }).clashes.map((one) => one.path)
  const mine = { ...aClash('/Work/Mine.md'), id: 'mine' }
  const theirs = { ...aClash('/Work/Theirs.md'), id: 'theirs' }
  const theyWrite = (clashes: Clash[]) => localStorage.setItem(KEY, JSON.stringify({ clashes }))
  test('a note the other window found waiting is kept when this one finds another', () => {
    theyWrite([theirs])
    record.clash(mine)
    expect(kept()).toEqual(['/Work/Theirs.md', '/Work/Mine.md'])
  })
  test('and when this one settles its own', () => {
    held([mine])
    theyWrite([mine, theirs])
    record.forget(mine.path)
    expect(kept()).toEqual(['/Work/Theirs.md'])
  })
  test('and one the other window settled does not come back', () => {
    held([mine, theirs])
    theyWrite([mine])
    record.clash({ ...mine, version: 3 })
    expect(kept()).toEqual(['/Work/Mine.md'])
  })
})
describe('signing out', () => {
  test('takes the other device’s words off this one', () => {
    record.clash(aClash('Plan.md'))
    expect(stored()).toContain('what the other device wrote')
    record.forgetEverything()
    expect(record.clashes).toHaveLength(0)
    expect(localStorage.getItem(KEY)).toBeNull()
  })
})
