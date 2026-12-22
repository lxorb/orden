import { describe, expect, test, vi } from 'vitest'

const disk = vi.hoisted(() => ({ current: null as import('../../../../test/disk').Disk | null }))
const refused = vi.hoisted(() => ({ times: 0 }))
type Asked = (command: string, args: Record<string, unknown>) => Promise<unknown> | undefined
const outside = vi.hoisted(() => ({ asked: null as Asked | null }))
vi.mock('../../platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/tauri')>()),
  isDesktop: true,
  isNative: true,
  invoke: (command: string, args?: Record<string, unknown>) => {
    if (command === 'write_note' && refused.times > 0) {
      refused.times -= 1
      return Promise.reject(new Error('no room'))
    }
    return outside.asked?.(command, args ?? {}) ?? disk.current!.invoke(command, args)
  },
}))
const { Disk, memoryStorage } = await import('../../../../test/disk')
const d = new Disk()
disk.current = d
vi.stubGlobal('localStorage', memoryStorage())
const { workspace } = await import('./workspace.svelte')
const { startAcross } = await import('./across')
await startAcross()
const ROOT = '/spaces/One'
const PATH = `${ROOT}/a.md`
async function opened(words: string) {
  await workspace.writesSettled()
  outside.asked = null
  d.reset()
  d.folders.add(ROOT)
  d.files.set(PATH, words)
  workspace.spaces = [{ id: 'one', name: 'One', root: ROOT }]
  workspace.activeSpaceId = 'one'
  workspace.tabs = []
  await workspace.loadTree()
  await workspace.open(PATH)
  return workspace.tabs[0]!.note
}
function change(note: Awaited<ReturnType<typeof opened>>, words: string) {
  note.edited([{ from: 0, to: note.latest.length, insert: words }], words)
}
test('an outside edit it had not heard of is taken in, not replaced', async () => {
  const note = await opened('a [[old]]\n\nend\n')
  d.files.set(PATH, 'a [[old]]\n\nend\nfrom a git pull\n')
  const after = 'a [[new]]\n\nend\n'
  change(note, after)
  const written = await workspace.saveNow(note, PATH)
  expect(d.files.get(PATH)).toBe('a [[new]]\n\nend\nfrom a git pull\n')
  expect(written).toEqual({ kind: 'written', words: 'a [[new]]\n\nend\nfrom a git pull\n' })
  expect(note.latest).toBe('a [[new]]\n\nend\nfrom a git pull\n')
  expect(note.dirty).toBe(false)
})
test('a refused write stays owed and lands', async () => {
  const note = await opened('a [[old]]\n')
  const after = 'a [[new]]\n'
  change(note, after)
  refused.times = 1
  const written = await workspace.saveNow(note, PATH)
  expect(written).toEqual({ kind: 'deferred' })
  expect(note.dirty).toBe(true)
  expect(d.files.get(PATH)).toBe('a [[old]]\n')
  await workspace.writesSettled()
  await vi.waitFor(() => expect(d.files.get(PATH)).toBe('a [[new]]\n'), { timeout: 5000 })
  expect(note.dirty).toBe(false)
})
const appended = () => void d.files.set(PATH, `${d.files.get(PATH) ?? ''}outside\n`)
test('a write that lands between the save’s read and its write is not written over: the save reads again, merges and lands', async () => {
  const note = await opened('a\nb\nc\n')
  note.replace('a\nB\nc\n')
  let once = true
  outside.asked = (command) => {
    if (command === 'write_note' && once) {
      once = false
      d.files.set(PATH, 'a\nb\nc\nd\n')
    }
    return undefined
  }
  expect(await workspace.saveNow(note, PATH)).toEqual({ kind: 'written', words: 'a\nB\nc\nd\n' })
  expect(d.files.get(PATH)).toBe('a\nB\nc\nd\n')
  expect(note.latest).toBe('a\nB\nc\nd\n')
  expect(note.dirty).toBe(false)
})
test('a file that changes before every write of a save is tried three times, then the save is owed and not shown saved', async () => {
  const note = await opened('a\nb\n')
  note.replace('A\nb\n')
  let tries = 0
  outside.asked = (command) => {
    if (command === 'write_note') {
      tries += 1
      appended()
    }
    return undefined
  }
  expect(await workspace.saveNow(note, PATH)).toEqual({ kind: 'deferred' })
  expect(tries).toBe(3)
  expect(note.dirty).toBe(true)
  expect(d.files.get(PATH)).toBe('a\nb\noutside\noutside\noutside\n')
  outside.asked = null
  await workspace.writesSettled()
  expect(d.files.get(PATH)).toBe('A\nb\noutside\noutside\noutside\n')
  expect(note.dirty).toBe(false)
})
test('a file that changes again between tries is merged from what the last try took in, so words taken back on it stay gone', async () => {
  const note = await opened('a\nb\n')
  note.replace('A\nb\n')
  const before = ['a\nb\no1\n', 'a\nb\n']
  outside.asked = (command) => {
    const next = command === 'write_note' ? before.shift() : undefined
    if (next !== undefined) d.files.set(PATH, next)
    return undefined
  }
  expect(await workspace.saveNow(note, PATH)).toEqual({ kind: 'written', words: 'A\nb\n' })
  expect(d.files.get(PATH)).toBe('A\nb\n')
})
test('a new note whose folder went before its first write makes the folder again and lands', async () => {
  await opened('a\n')
  const SUB = `${ROOT}/Sub`
  const NEW = `${SUB}/New.md`
  d.folders.add(SUB)
  await workspace.loadTree()
  outside.asked = (command, args) => {
    if (command === 'look_note' && args.path === NEW) {
      outside.asked = null
      d.folders.delete(SUB)
    }
    return undefined
  }
  const tab = workspace.openUnsaved('note', 'mine\n', 'New')
  expect(await workspace.save(tab, SUB, 'New.md')).toBe(NEW)
  expect(d.folders.has(SUB)).toBe(true)
  expect(d.files.get(NEW)).toBe('mine\n')
  expect(tab.note.dirty).toBe(false)
})
test('a new note’s first write says nothing was there, and where a file came meanwhile it is refused and that file kept as a version', async () => {
  await opened('a\n')
  const NEW = `${ROOT}/New.md`
  const said: unknown[] = []
  const kept: unknown[] = []
  outside.asked = (command, args) => {
    if (command === 'write_note' && args.path === NEW) {
      if (said.length === 0) d.files.set(NEW, 'theirs\n')
      said.push(args.was)
    }
    if (command === 'snapshot_note' && args.path === NEW) kept.push(args.content)
    return undefined
  }
  const tab = workspace.openUnsaved('note', 'mine\n', 'New')
  expect(await workspace.save(tab, ROOT, 'New.md')).toBe(NEW)
  expect(said).toEqual(['none', { token: expect.any(String) }])
  expect(kept).toEqual(['theirs\n'])
  expect(d.files.get(NEW)).toBe('mine\n')
})
test('another write at any step of a save is never lost', async () => {
  const steps: string[] = []
  const first = await opened('a\nb\n')
  outside.asked = (command) => void steps.push(command)
  first.replace('MINE\nb\n')
  await workspace.saveNow(first, PATH)
  await workspace.writesSettled()
  expect(steps).toContain('write_note')
  for (const [at, step] of steps.entries()) {
    const note = await opened('a\nb\n')
    let asked = 0
    outside.asked = () => {
      if (asked++ === at) appended()
      return undefined
    }
    note.replace('MINE\nb\n')
    await workspace.saveNow(note, PATH)
    await workspace.writesSettled()
    expect([step, d.files.get(PATH)]).toEqual([step, 'MINE\nb\noutside\n'])
  }
})
test('a write held back until a later write landed is refused by what it read, and the file keeps the later words', async () => {
  const note = await opened('a\nb\n')
  note.replace('A\nb\n')
  let release: () => Promise<unknown> = () => Promise.resolve()
  const held = new Promise<unknown>((answer) => {
    outside.asked = (command, args) => {
      if (command !== 'write_note') return undefined
      outside.asked = null
      release = () => {
        const late = disk.current!.invoke(command, args)
        answer(late)
        return late
      }
      return held
    }
  })
  const saving = workspace.saveNow(note, PATH)
  await vi.waitFor(() => expect(outside.asked).toBeNull())
  const read = (await d.invoke('look_note', { path: PATH })) as { token: string }
  expect(await d.invoke('write_note', { path: PATH, content: 'a\nb\nlater\n', was: { token: read.token } })).toBeNull()
  expect(await release()).toBe('changed')
  expect(d.files.get(PATH)).toBe('a\nb\nlater\n')
  await saving
  await workspace.writesSettled()
  expect(d.files.get(PATH)).toBe('A\nb\nlater\n')
})
describe('a write of words sync brought, through the arrived lane (lxorb/orden-issues#2275 step 2)', () => {
  test('held back until a later write landed is refused by what it read, and the file keeps the later words', async () => {
    await opened('a\nb\n')
    const { providePort, ChangedSince } = await import('@orden/contracts')
    const { writeArrivedOver } = await import('../../platform/src/api')
    const { downFor } = await import('../../documents/src/api')
    const lane = providePort('writes.arrived', { now: writeArrivedOver })
    try {
      const read = (await d.invoke('look_note', { path: PATH })) as { token: string }
      let release: () => Promise<unknown> = () => Promise.resolve()
      const held = new Promise<unknown>((answer) => {
        outside.asked = (command, args) => {
          if (command !== 'write_note') return undefined
          outside.asked = null
          release = () => {
            const late = disk.current!.invoke(command, args)
            answer(late)
            return late
          }
          return held
        }
      })
      const synced = { arrivedOnly: () => true } as unknown as Parameters<typeof downFor>[0]
      const writing = downFor(synced, PATH)('a\nb\nfrom sync\n', { kind: 'text', text: 'a\nb\n', token: read.token })
      await vi.waitFor(() => expect(outside.asked).toBeNull())
      expect(
        await d.invoke('write_note', { path: PATH, content: 'a\nb\nlater\n', was: { token: read.token } }),
      ).toBeNull()
      expect(await release()).toBe('changed')
      await expect(writing).rejects.toBeInstanceOf(ChangedSince)
      expect(d.files.get(PATH)).toBe('a\nb\nlater\n')
    } finally {
      lane()
    }
  })
})
