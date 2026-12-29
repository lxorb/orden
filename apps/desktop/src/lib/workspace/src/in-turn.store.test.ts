import { describe, expect, test, vi } from 'vitest'
import { disk, machine } from '../../../../test/machine'

const refused = vi.hoisted(() => ({ times: 0 }))
type Asked = (command: string, args: Record<string, unknown>) => Promise<unknown> | undefined
const outside = vi.hoisted(() => ({ asked: null as Asked | null }))
vi.mock('../../platform/src/tauri', () =>
  machine({
    invoke: (command: string, args?: Record<string, unknown>) => {
      if (command === 'write_note' && refused.times > 0) {
        refused.times -= 1
        return Promise.reject(new Error('no room'))
      }
      return outside.asked?.(command, args ?? {}) ?? disk.invoke(command, args)
    },
  }),
)
const askPlace = vi.hoisted(() => vi.fn())
vi.mock('../../save-place/src/api', () => ({ askPlace }))
const { elapse } = await import('../../../../test/effects/settle')
const { TURN_HUNG_AFTER, waited } = await import('../../platform/src/api')
const { workspace } = await import('./workspace.svelte')
const { startAcross } = await import('./across')
const { fileInto } = await import('./api')
await import('../../sync-ports')
await import('../../workspace-ports')
await startAcross()
const ROOT = '/spaces/One'
const PATH = `${ROOT}/a.md`
const [TAKEN, REFUSED] = [{ took: true }, { took: false }]
async function opened(words: string) {
  await workspace.writesSettled()
  outside.asked = null
  disk.reset()
  disk.folders.add(ROOT)
  disk.files.set(PATH, words)
  workspace.changeSpaces(() => [{ id: 'one', name: 'One', root: ROOT }])
  workspace.activeSpaceId = 'one'
  workspace.tabs = []
  await workspace.loadTree()
  await workspace.open(PATH)
  return workspace.tabs[0]!.note
}
function change(note: Awaited<ReturnType<typeof opened>>, words: string) {
  note.edited([{ from: 0, to: note.text.length, insert: words }], words)
}
test('an outside edit it had not heard of is taken in, not replaced', async () => {
  const note = await opened('a [[old]]\n\nend\n')
  disk.files.set(PATH, 'a [[old]]\n\nend\nfrom a git pull\n')
  const after = 'a [[new]]\n\nend\n'
  change(note, after)
  const written = await workspace.saveNow(note, PATH)
  expect(disk.files.get(PATH)).toBe('a [[new]]\n\nend\nfrom a git pull\n')
  expect(written).toEqual({ kind: 'written', words: 'a [[new]]\n\nend\nfrom a git pull\n' })
  expect(note.text).toBe('a [[new]]\n\nend\nfrom a git pull\n')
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
  expect(disk.files.get(PATH)).toBe('a [[old]]\n')
  await workspace.writesSettled()
  await vi.waitFor(() => expect(disk.files.get(PATH)).toBe('a [[new]]\n'), { timeout: 5000 })
  expect(note.dirty).toBe(false)
})
const appended = () => void disk.files.set(PATH, `${disk.files.get(PATH) ?? ''}outside\n`)
test('a write that lands between the save’s read and its write is not written over: the save reads again, merges and lands', async () => {
  const note = await opened('a\nb\nc\n')
  note.replace('a\nB\nc\n')
  let once = true
  outside.asked = (command) => {
    if (command === 'write_note' && once) {
      once = false
      disk.files.set(PATH, 'a\nb\nc\nd\n')
    }
    return undefined
  }
  expect(await workspace.saveNow(note, PATH)).toEqual({ kind: 'written', words: 'a\nB\nc\nd\n' })
  expect(disk.files.get(PATH)).toBe('a\nB\nc\nd\n')
  expect(note.text).toBe('a\nB\nc\nd\n')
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
  expect(disk.files.get(PATH)).toBe('a\nb\noutside\noutside\noutside\n')
  outside.asked = null
  await workspace.writesSettled()
  expect(disk.files.get(PATH)).toBe('A\nb\noutside\noutside\noutside\n')
  expect(note.dirty).toBe(false)
})
test('a file that changes again between tries is merged from what the last try took in, so words taken back on it stay gone', async () => {
  const note = await opened('a\nb\n')
  note.replace('A\nb\n')
  const before = ['a\nb\no1\n', 'a\nb\n']
  outside.asked = (command) => {
    const next = command === 'write_note' ? before.shift() : undefined
    if (next !== undefined) disk.files.set(PATH, next)
    return undefined
  }
  expect(await workspace.saveNow(note, PATH)).toEqual({ kind: 'written', words: 'A\nb\n' })
  expect(disk.files.get(PATH)).toBe('A\nb\n')
})
test('a new note whose folder went before its first write makes the folder again and lands', async () => {
  await opened('a\n')
  const SUB = `${ROOT}/Sub`
  const NEW = `${SUB}/New.md`
  disk.folders.add(SUB)
  await workspace.loadTree()
  outside.asked = (command, args) => {
    if (command === 'look_note' && args.path === NEW) {
      outside.asked = null
      disk.folders.delete(SUB)
    }
    return undefined
  }
  const tab = workspace.openUnsaved('note', 'mine\n', 'New')
  expect(await workspace.save(tab, SUB, 'New.md')).toBe(NEW)
  expect(disk.folders.has(SUB)).toBe(true)
  expect(disk.files.get(NEW)).toBe('mine\n')
  expect(tab.note.dirty).toBe(false)
})
test('a new note’s first write says nothing was there, and where a file came meanwhile it is refused and that file kept as a version', async () => {
  await opened('a\n')
  const NEW = `${ROOT}/New.md`
  const said: unknown[] = []
  const kept: unknown[] = []
  outside.asked = (command, args) => {
    if (command === 'write_note' && args.path === NEW) {
      if (said.length === 0) disk.files.set(NEW, 'theirs\n')
      said.push(args.was)
    }
    if (command === 'snapshot_note' && args.path === NEW) kept.push(args.content)
    return undefined
  }
  const tab = workspace.openUnsaved('note', 'mine\n', 'New')
  expect(await workspace.save(tab, ROOT, 'New.md')).toBe(NEW)
  expect(said).toEqual(['none', { token: expect.any(String) }])
  expect(kept).toEqual(['theirs\n'])
  expect(disk.files.get(NEW)).toBe('mine\n')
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
    expect([step, disk.files.get(PATH)]).toEqual([step, 'MINE\nb\noutside\n'])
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
        const late = disk.invoke(command, args)
        answer(late)
        return late
      }
      return held
    }
  })
  const saving = workspace.saveNow(note, PATH)
  await vi.waitFor(() => expect(outside.asked).toBeNull())
  const read = (await disk.invoke('look_note', { path: PATH })) as { token: string }
  expect(
    await disk.invoke('write_note', { path: PATH, content: 'a\nb\nlater\n', was: { token: read.token } }),
  ).toMatchObject(TAKEN)
  expect(await release()).toMatchObject(REFUSED)
  expect(disk.files.get(PATH)).toBe('a\nb\nlater\n')
  await saving
  await workspace.writesSettled()
  expect(disk.files.get(PATH)).toBe('A\nb\nlater\n')
})
async function after(ms: number, run: () => Promise<unknown>): Promise<unknown> {
  vi.useFakeTimers()
  try {
    let heard: unknown = 'nothing'
    run().then(
      (said) => (heard = said),
      (error: unknown) => (heard = error),
    )
    await elapse(ms)
    expect(heard).not.toBe('nothing')
    return heard
  } finally {
    vi.useRealTimers()
  }
}
describe('a write that never answers', () => {
  function hung(lands: 'at once' | 'late') {
    let land = (): Promise<unknown> => Promise.resolve()
    outside.asked = (command, args) => {
      if (command !== 'write_note') return undefined
      outside.asked = null
      const landed = () => disk.invoke(command, args)
      if (lands === 'at once') void landed()
      else land = landed
      return new Promise(() => undefined)
    }
    return () => land()
  }
  async function givenUp(first: string, lands: 'at once' | 'late', then = first) {
    const note = await opened('a b\n')
    const land = hung(lands)
    vi.useFakeTimers()
    try {
      note.replace(first)
      const saved = workspace.saveNow(note, PATH)
      await elapse(TURN_HUNG_AFTER - 100)
      note.replace(then)
      expect(note.dirty).toBe(true)
      await elapse(100)
      expect(await saved).toEqual({ kind: 'deferred' })
    } finally {
      vi.useRealTimers()
    }
    await workspace.writesSettled()
    expect([disk.files.get(PATH), note.text, note.dirty]).toEqual([then, then, false])
    return land
  }
  test('leaves the note unsaved, the words typed after it land, and the late write is refused', async () => {
    const land = await givenUp('a b c\n', 'late', 'a b c d\n')
    expect(await land()).toMatchObject(REFUSED)
    expect(disk.files.get(PATH)).toBe('a b c d\n')
  })
  test('but landed is known by the next read as the note’s own words, not as an edit to merge', async () => {
    await givenUp('a\n', 'at once', 'a b\n')
  })
  test('and lands after the note went back to the words it read is written over by them', async () => {
    const land = await givenUp('a\n', 'late', 'a b\n')
    const note = workspace.tabs[0]!.note
    await land()
    expect(disk.files.get(PATH)).toBe('a\n')
    const { wroteHere } = await import('../../documents/src/api')
    await wroteHere(PATH)
    await workspace.writesSettled()
    expect([disk.files.get(PATH), note.text, note.dirty]).toEqual(['a b\n', 'a b\n', false])
  })
  test('is forgotten once other words landed, so the same words from outside are an edit again', async () => {
    await givenUp('a\n', 'late', 'a b c\n')
    const note = workspace.tabs[0]!.note
    disk.files.set(PATH, 'a\n')
    const { wroteHere } = await import('../../documents/src/api')
    await wroteHere(PATH)
    await workspace.writesSettled()
    expect([disk.files.get(PATH), note.text, note.dirty]).toEqual(['a\n', 'a\n', false])
  })
  test('answers whoever writes a file no tab shows, and comes too late to touch the words written next', async () => {
    const { changeText } = await import('../../file-writes/src/api')
    const { Unanswered } = await import('../../platform/src/api')
    await opened('a\n')
    workspace.tabs = []
    const land = hung('late')
    const heard = await after(TURN_HUNG_AFTER, () => changeText(workspace, PATH, () => 'old\n'))
    expect(heard).toBeInstanceOf(Unanswered)
    await changeText(workspace, PATH, () => 'new\n')
    expect(await land()).toMatchObject(REFUSED)
    expect(disk.files.get(PATH)).toBe('new\n')
  })
  test('and lands after a canvas went back to what it read does not take the canvas along', async () => {
    const at = `${ROOT}/a.canvas`
    const [was, other] = ['{"nodes":[],"edges":[]}', '{"nodes":[],"edges":[],"x":1}']
    await opened('a\n')
    disk.files.set(at, was)
    await workspace.loadTree()
    await workspace.open(at)
    const note = workspace.documentAt(at)!
    const land = hung('late')
    await after(TURN_HUNG_AFTER, () => {
      note.replace(other)
      return workspace.saveNow(note, at)
    })
    note.replace(was)
    await workspace.saveNow(note, at)
    expect(note.dirty).toBe(false)
    await land()
    expect(disk.files.get(at)).toBe(other)
    const { wroteHere } = await import('../../documents/src/api')
    await wroteHere(at)
    await workspace.writesSettled()
    expect([disk.files.get(at), note.text, note.dirty]).toEqual([was, was, false])
  })
  test.each(['at once', 'late'] as const)(
    'by an undo of a replacement that landed %s is not taken for an edit of somebody else when undone again',
    async (lands) => {
      const { changeOf } = await import('@orden/scan/search/replace')
      await opened('one X two\n')
      workspace.tabs = []
      workspace.undone.stack = []
      await workspace.replaceInNotes([changeOf(PATH, 'one X two\n', [{ from: 4, to: 6, insert: '' }])])
      expect(disk.files.get(PATH)).toBe('one two\n')
      hung(lands)
      await after(TURN_HUNG_AFTER, () => workspace.undoFileAction())
      expect(workspace.undone.stack).toHaveLength(1)
      await workspace.undoFileAction()
      expect(disk.files.get(PATH)).toBe('one X two\n')
      expect(workspace.undone.stack).toHaveLength(0)
    },
  )
  test('by a replacement or a merge that landed after all is not made twice', async () => {
    const { changeOf } = await import('@orden/scan/search/replace')
    await opened('a\n')
    workspace.tabs = []
    workspace.undone.stack = []
    const replace = () => workspace.replaceInNotes([changeOf(PATH, 'a\n', [{ from: 1, to: 1, insert: 'b' }])])
    hung('at once')
    await after(TURN_HUNG_AFTER, replace)
    expect(await replace()).toBe(1)
    expect(disk.files.get(PATH)).toBe('ab\n')
    await workspace.undoFileAction()
    expect(disk.files.get(PATH)).toBe('a\n')
    const from = `${ROOT}/b.md`
    disk.files.set(from, 'more\n')
    await workspace.loadTree()
    hung('at once')
    await after(TURN_HUNG_AFTER, () => workspace.mergeInto(from, PATH))
    expect(disk.files.get(from)).toBe('more\n')
    await workspace.mergeInto(from, PATH)
    expect(disk.files.get(PATH)?.split('more')).toHaveLength(2)
    expect(disk.files.has(from)).toBe(false)
  })
  test('by an undo of a merge that landed after all has the note back once and is undone the rest of the way by the next undo', async () => {
    await opened('a\n')
    const from = `${ROOT}/b.md`
    disk.files.set(from, 'more\n')
    await workspace.loadTree()
    const { protection } = await import('../../protect/src/api')
    protection.set(ROOT, from, 'device')
    workspace.undone.stack = []
    await workspace.mergeInto(from, PATH)
    workspace.tabs = []
    hung('at once')
    await after(TURN_HUNG_AFTER, () => workspace.undoFileAction())
    const now = () => [disk.files.get(PATH), disk.files.get(from), disk.files.size, workspace.undone.stack.length]
    expect(now()).toEqual(['a\n\n---\n\nmore\n', 'more\n', 2, 1])
    expect(protection.agentsMay(from)).toBe(false)
    await workspace.undoFileAction()
    expect(now()).toEqual(['a\n', 'more\n', 2, 0])
    expect(protection.agentsMay(from)).toBe(false)
  })
})
describe('a disk that answers after 40 seconds', () => {
  function slow(...commands: string[]) {
    outside.asked = (command, args) =>
      commands.includes(command) ? waited(40_000).then(() => disk.invoke(command, args)) : undefined
  }
  test.each(['write_note', 'look_note'])(
    'to %s gets the words of an open note and is then left alone',
    async (command) => {
      const note = await opened('a\n')
      slow(command)
      await after(300_000, () => {
        note.replace('a b\n')
        return workspace.saveNow(note, PATH)
      })
      expect([disk.files.get(PATH), note.dirty, workspace.saveTrouble]).toEqual(['a b\n', false, null])
      const asked = disk.sent.length
      await after(300_000, () => Promise.resolve())
      expect(disk.sent).toHaveLength(asked)
    },
  )
  test('to the delete of a note closes its tab and leaves the delete to undo', async () => {
    await opened('a\n')
    workspace.undone.stack = []
    slow('trash_item', 'delete_note')
    await after(41_000, () => workspace.remove(PATH, false))
    expect(disk.files.has(PATH)).toBe(false)
    expect([workspace.tabs.length, workspace.undone.stack.map((one) => one.kind)]).toEqual([0, ['delete']])
  })
  test('to a move or a removal by sync is waited for, and the app hears of it', async () => {
    await opened('a\n')
    disk.files.set(`${ROOT}/Old/c.md`, 'c\n')
    disk.folders.add(`${ROOT}/Old`)
    const { appWorld } = await import('../../sync-client/src/api')
    const told: string[] = []
    const say = (one: string) => Promise.resolve(void told.push(one))
    const { disk: synced } = appWorld(() => null, {
      holdingWrites: (_from, run) => run(),
      moved: () => say('moved'),
      gone: () => say('gone'),
      written: () => undefined,
      left: () => Promise.resolve(false),
    })
    const was = await synced.look(`${ROOT}/Old/c.md`)
    slow('rename_note', 'delete_note', 'remove_empty_folder')
    await after(41_000, () => synced.move(PATH, `${ROOT}/z.md`, 'file'))
    await after(41_000, () => synced.remove(`${ROOT}/Old/c.md`, was))
    await after(41_000, () => synced.rmdir(`${ROOT}/Old`))
    expect(told).toEqual(['moved', 'gone', 'gone'])
  })
})
describe('a write of words sync brought, through the arrived lane (lxorb/orden-issues#2275 step 2)', () => {
  test('held back until a later write landed is refused by what it read, and the file keeps the later words', async () => {
    await opened('a\nb\n')
    const { providePort, ChangedSince } = await import('@orden/contracts')
    const { writeArrivedOver } = await import('../../platform/src/api')
    const { downFor } = await import('../../documents/src/api')
    const lane = providePort('writes.arrived', { now: writeArrivedOver })
    try {
      const read = (await disk.invoke('look_note', { path: PATH })) as { token: string }
      let release: () => Promise<unknown> = () => Promise.resolve()
      const held = new Promise<unknown>((answer) => {
        outside.asked = (command, args) => {
          if (command !== 'write_note') return undefined
          outside.asked = null
          release = () => {
            const late = disk.invoke(command, args)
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
        await disk.invoke('write_note', { path: PATH, content: 'a\nb\nlater\n', was: { token: read.token } }),
      ).toMatchObject(TAKEN)
      expect(await release()).toMatchObject(REFUSED)
      await expect(writing).rejects.toBeInstanceOf(ChangedSince)
      expect(disk.files.get(PATH)).toBe('a\nb\nlater\n')
    } finally {
      lane()
    }
  })
})
describe('what needs the file of a draft', () => {
  const FILE = `${ROOT}/Egrets.md`
  const words = 'Egrets\n\nby the lake\n'
  const unasked = () => {
    const tab = workspace.openUnsaved('note', words, 'Egrets')
    return { tab, saved: workspace.save(tab, undefined, undefined, true) }
  }
  const begins = {
    'saved as the window went out of sight': () => unasked().tab,
    'opened with words': () => {
      workspace.openWords('Egrets', words, 'one')
      return workspace.active!
    },
  }
  test.each(Object.entries(begins))(
    'gets the one that is being made: %s (lxorb/orden-issues#2499)',
    async (_, begin) => {
      await opened('a\n')
      let open = (): void => undefined
      const opens = new Promise<void>((done) => (open = done))
      const met = new Promise<void>((done) => {
        outside.asked = (command, args) => {
          if (args.path !== FILE) return undefined
          outside.asked = null
          done()
          return opens.then(() => disk.invoke(command, args))
        }
      })
      const tab = begin()
      await met
      const asked = [workspace.savedFirst(tab), workspace.save(tab)]
      const dropped = fileInto(new File(['x'], 'list.csv'), tab)
      open()
      expect(await Promise.all(asked)).toEqual([FILE, FILE])
      expect(await dropped).toMatch(/\.csv$/)
      expect([...disk.files.keys()].filter((path) => path.includes('Egrets'))).toEqual([FILE])
    },
  )
  test('is asked for a place though a save nobody asked for found none (lxorb/orden-issues#2499)', async () => {
    await opened('a\n')
    workspace.activeSpaceId = null
    const { tab, saved } = unasked()
    expect(await Promise.all([saved, workspace.savedFirst(tab), workspace.savedFirst(tab)])).toEqual([null, null, null])
    expect(askPlace).toHaveBeenCalledOnce()
  })
})
