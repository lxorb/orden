import { beforeEach, describe, expect, test, vi } from 'vitest'
import { withLook } from '../../../../test/look'

const disk = vi.hoisted(() => ({
  notes: new Map<string, string>(),
  waiting: [] as { id: string; text: string }[],
  left: null as string | null,
  backups: [] as string[],
  kept: new Map<string, string>(),
  odd: new Set<string>(),
}))
vi.mock('../../crate/src/native', () => ({
  invoke: withLook((command: string, args: { path?: string; id?: string; bytes?: Uint8Array }) => {
    switch (command) {
      case 'shortcuts_added':
        return Promise.resolve(disk.waiting.map((one) => ({ ...one })))
      case 'shortcuts_added_taken':
        disk.waiting = disk.waiting.filter((one) => one.id !== args.id)
        return Promise.resolve()
      case 'shortcuts_left_inbox':
        return Promise.resolve(disk.left)
      case 'spaces_root':
        return Promise.resolve('/Orden')
      case 'read_tree':
        return Promise.resolve({
          children: disk.backups.map((name) => ({
            name,
            path: `/Orden/.orden/.backups/${name}`,
            is_dir: true,
          })),
        })
      case 'read_note': {
        const said = disk.odd.has(args.path ?? '') ? undefined : disk.notes.get(args.path ?? '')
        return said === undefined ? Promise.reject(new Error('no note')) : Promise.resolve(said)
      }
      case 'file_there':
        return Promise.resolve(disk.notes.has(args.path ?? ''))
      case 'write_own':
        disk.notes.set(args.path ?? '', new TextDecoder().decode(args.bytes))
        return Promise.resolve()
      default:
        return Promise.reject(new Error(`no ${command} here`))
    }
  }),
}))
vi.mock('../../web-backend/src/api', () => ({
  keptCameFrom: () => Promise.resolve([{ root: '/Orden/.orden/Notes/Notes', from: '/Orden/Notes' }]),
  keptFolder: (path: string) =>
    Promise.resolve(
      path === '/Orden/.orden/Notes/Notes'
        ? {
            name: '/Orden/.orden/Notes',
            readText: (rel: string) => Promise.resolve(disk.odd.has(rel) ? null : (disk.kept.get(rel) ?? null)),
            read: (rel: string) =>
              Promise.resolve(disk.kept.has(rel) ? new TextEncoder().encode(disk.kept.get(rel)) : null),
          }
        : null,
    ),
}))
const { takeAdded, TAKEN } = await import('./shortcuts')
const added: string[] = []
const add = (text: string) => {
  added.push(text)
  return Promise.resolve(true)
}
beforeEach(() => {
  disk.notes.clear()
  disk.kept.clear()
  disk.waiting = []
  disk.left = null
  disk.backups = []
  disk.odd.clear()
  added.length = 0
})
describe('a task from Shortcuts', () => {
  test('goes to the inbox quick add writes to, and is let go only once it is there', async () => {
    disk.waiting = [
      { id: '1-0.txt', text: 'buy milk' },
      { id: '2-0.txt', text: 'call mum' },
    ]
    expect(await takeAdded(add)).toBe(2)
    expect(added).toEqual(['buy milk', 'call mum'])
    expect(disk.waiting).toEqual([])
  })
  test('waits while there is no inbox to write to', async () => {
    disk.waiting = [{ id: '1-0.txt', text: 'buy milk' }]
    expect(await takeAdded(() => Promise.resolve(false))).toBe(0)
    expect(disk.waiting).toHaveLength(1)
  })
  test('is asked for under the id it had, wherever it waited, when the app ended before it was let go', async () => {
    disk.waiting = [{ id: '1-0.txt', text: 'buy milk' }]
    disk.left = '/Orden/Notes/.Inbox.md'
    disk.notes.set(disk.left, '- [ ] call mum\n- [ ] call mum\n')
    const asked: string[] = []
    const says = (then: () => Promise<boolean>) => (text: string, id: string) => {
      asked.push(`${text} ${id}`)
      return then()
    }
    await expect(takeAdded(says(() => Promise.reject(new Error('the app ends'))))).rejects.toThrow('the app ends')
    const before = asked.splice(0)
    expect(await takeAdded(says(() => Promise.resolve(true)))).toBe(3)
    expect(before).toEqual([asked[0], asked[2]])
    expect(new Set(asked).size).toBe(3)
    for (const one of asked) expect(one).toMatch(/ [A-Za-z0-9_-]{1,64}$/)
  })
})
describe('a task an older build wrote into the folder a space was moved out of', () => {
  const OLD = '/Orden/Notes/.Inbox.md'
  test('is picked up once: only what was written after the move', async () => {
    disk.left = OLD
    disk.backups = ['Notes 20261101 101010', 'Notes 20261105 090000', 'Other 20261106 000000']
    disk.notes.set('/Orden/.orden/.backups/Notes 20261105 090000/.Inbox.md', '- [ ] old\n')
    disk.notes.set(OLD, '- [ ] old\n- [ ] new one\n- [x] done\n')
    disk.kept.set('.Inbox.md', '- [x] old\n')
    expect(await takeAdded(add)).toBe(1)
    expect(added).toEqual(['new one'])
    expect(disk.notes.get(`/Orden/.orden/Notes/${TAKEN}`)).toBe(disk.notes.get(OLD))
    expect(await takeAdded(add)).toBe(0)
    expect(added).toEqual(['new one'])
    disk.notes.set(OLD, `${disk.notes.get(OLD) ?? ''}- [ ] newer\n`)
    expect(await takeAdded(add)).toBe(1)
    expect(added).toEqual(['new one', 'newer'])
  })
  test('without a backup, what the kept space already holds is not added again', async () => {
    disk.left = OLD
    disk.notes.set(OLD, '- [ ] old\n- [ ] new one\n')
    disk.kept.set('.Inbox.md', '- [ ] old\n')
    expect(await takeAdded(add)).toBe(1)
    expect(added).toEqual(['new one'])
  })
  test('is not added again, nor its mark written over, where the mark will not read (lxorb/orden-issues#2240)', async () => {
    disk.left = OLD
    const marker = `/Orden/.orden/Notes/${TAKEN}`
    disk.notes.set(OLD, '- [ ] old\n- [ ] new one\n')
    disk.notes.set(marker, 'not words')
    disk.odd.add(marker)
    expect(await takeAdded(add)).toBe(0)
    expect(added).toEqual([])
    expect(disk.notes.get(marker)).toBe('not words')
  })
  test('is not added again where the kept copy, with no mark and no backup, will not read (lxorb/orden-issues#2240)', async () => {
    disk.left = OLD
    disk.notes.set(OLD, '- [ ] old\n- [ ] new one\n')
    disk.kept.set('.Inbox.md', 'not words')
    disk.odd.add('.Inbox.md')
    expect(await takeAdded(add)).toBe(0)
    expect(added).toEqual([])
    expect(disk.notes.has(`/Orden/.orden/Notes/${TAKEN}`)).toBe(false)
  })
  test('is left alone in a folder that is still a space', async () => {
    disk.left = '/Orden/Work/.Inbox.md'
    disk.notes.set('/Orden/Work/.Inbox.md', '- [ ] live\n')
    expect(await takeAdded(add)).toBe(0)
    expect(added).toEqual([])
  })
  test('is not added again where the one after it could not be, and one written twice is two', async () => {
    disk.left = OLD
    disk.kept.set('.Inbox.md', '- [ ] a\n')
    disk.notes.set(OLD, '- [ ] a\n- [ ] a\n* [ ] b\nnot a task\n- [ ] c\n')
    let room = 2
    const fills = (text: string) => (room-- > 0 ? add(text) : Promise.resolve(false))
    expect(await takeAdded(fills)).toBe(2)
    expect(await takeAdded(add)).toBe(1)
    expect(await takeAdded(add)).toBe(0)
    expect(added).toEqual(['a', 'b', 'c'])
  })
})
