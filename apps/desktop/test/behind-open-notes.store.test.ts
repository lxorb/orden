import '../src/lib/sync-ports'
import { providePort } from '@orden/contracts'
import { changeOf } from '@orden/scan/search/replace'
import { writeShortcut } from '@orden/scan/shortcut'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { withLook } from './look'
const { Disk, memoryStorage } = await import('./disk')
const disk = new Disk()
const { files } = disk
const [ROOT, HOME] = ['/space', '/home']
const PLAN = `${ROOT}/Plan.md`
const IDEA = `${ROOT}/Idea.md`
const NOTE = `${ROOT}/sub/Note.md`
const OTHER = `${ROOT}/Other.md`
const SHUT = `${ROOT}/sub/Shut.md`
const LINK = `${ROOT}/Site.url`
const COMING = `${ROOT}/Coming.md`
const shutRoots = vi.hoisted(() => new Set<string>())
const shut = (path: string) => [...shutRoots].some((root) => path === root || path.startsWith(`${root}/`))
vi.mock('../src/lib/sharing/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/lib/sharing/src/api')>()),
  canWriteAt: (path: string) => !shut(path),
}))
let meanwhile: { on: string; path?: string | undefined; run: () => unknown } | null = null
const during = (on: string, path: string | undefined, run: () => unknown) => (meanwhile = { on, path, run })
providePort('backend.web', {
  invoke: withLook(async <T>(command: string, args?: Record<string, unknown>) => {
    const meant = meanwhile
    if (meant?.on === command && (meant.path === undefined || args?.path === meant.path)) {
      meanwhile = null
      await meant.run()
    }
    if (command === 'path_exists') return (disk.spelled(String(args?.path)) !== null) as T
    return disk.invoke(command, args) as Promise<T>
  }),
})
vi.stubGlobal('localStorage', memoryStorage())
const { workspace, acrossStarting } = await import('../src/lib/workspace/src/api')
await (await acrossStarting()).startAcross()
const { links } = await import('../src/lib/link-index/src/api')
await import('../src/lib/features')
const { startup } = await import('../src/lib/launch/src/api')
const { record } = await import('../src/lib/sync-mirror/src/api')
const { arriving } = await import('../src/lib/accounts/src/api')
const TYPED = 'typed meanwhile '
const FIRST = 'first\n\nsecond\n'
const SPLIT = 'first\n\n'.length
const type = (path: string, words = TYPED) =>
  workspace.documentAt(path)!.live.edit([{ from: 0, to: 0, insert: words }], { userEvent: 'input' })
const text = (path: string) => {
  workspace.documentAt(path)?.flush()
  return workspace.documentAt(path)?.text
}
const merge = () => workspace.mergeInto(IDEA, PLAN)
const split = () => workspace.splitAtCaret(SPLIT)
const undo = async () => {
  await workspace.undoFileAction()
  await workspace.writesSettled()
}
const steps = () => workspace.undone.stack.map((one) => one.kind)
const holdSpaces = (...spaces: { id: string; name: string; root: string }[]) => workspace.changeSpaces(() => spaces)
async function indexed() {
  await workspace.loadTree()
  void startup.shown()
  await links.build(ROOT)
  links.fileAdded(['pics/p.png'])
}
beforeEach(async () => {
  await workspace.writesSettled()
  meanwhile = null
  shutRoots.clear()
  providePort('writes.gate', { refuses: (path) => (shut(path) ? 'read' : null), holdsSpaceAt: () => false })
  disk.reset()
  for (const folder of [ROOT, HOME, `${ROOT}/sub`, `${ROOT}/pics`]) disk.folders.add(folder)
  files.set(PLAN, FIRST)
  files.set(IDEA, '# Idea\n')
  files.set(NOTE, '![p](../pics/p.png)\n')
  files.set(`${ROOT}/pics/p.png`, 'png')
  holdSpaces({ id: 's', name: 'Notes', root: ROOT }, { id: 'h', name: 'Home', root: HOME })
  workspace.activeSpaceId = 's'
  workspace.tabs = []
  workspace.undone.stack = []
  await indexed()
})
describe('what is typed into an open note while it is written to stays, in the note and on disk', () => {
  const THEIRS = 'first\n\nsecond, from the other device\n'
  const site = (title: string, year: number) => writeShortcut('https://example.com/', title, new Date(year, 0))
  const settle = (path: string, theirs: string, how: 'theirs' | 'both') =>
    record.settle({ path, id: 'n', version: 2, theirs, at: 1 }, how)
  const toHome = () => workspace.move(NOTE, HOME)
  const nothing = () => Promise.resolve()
  type Case = [what: string, path: string, first: () => Promise<unknown>, on: string, at: string | undefined]
  const cases: [...Case, act: () => Promise<unknown>, now: string, words: string][] = [
    ['a merge into it', PLAN, nothing, 'snapshot_note', PLAN, merge, PLAN, `${FIRST}\n---\n\n# Idea\n`],
    ['a split of it', PLAN, nothing, 'snapshot_note', PLAN, split, PLAN, 'first\n\n[[second]]\n'],
    [
      'a move that rewrites its links',
      NOTE,
      nothing,
      'rename_note',
      undefined,
      toHome,
      `${HOME}/Note.md`,
      '![p](pics/p.png)\n',
    ],
    ['the undo of a merge', PLAN, merge, 'write_note', IDEA, undo, PLAN, FIRST],
    ['the undo of a split', PLAN, split, 'delete_note', undefined, undo, PLAN, FIRST],
    ['the undo of that move', NOTE, toHome, 'write_note', NOTE, undo, NOTE, '![p](../pics/p.png)\n'],
    [
      'taking the other device’s copy',
      PLAN,
      nothing,
      'write_note',
      PLAN,
      () => settle(PLAN, THEIRS, 'theirs'),
      PLAN,
      THEIRS,
    ],
    [
      'keeping both of a web page',
      LINK,
      nothing,
      'write_note',
      LINK,
      () => settle(LINK, site('There', 2025), 'both'),
      LINK,
      site('Here', 2025),
    ],
  ]
  test.each(cases)('%s', async (_what, path, first, on, at, act, now, words) => {
    files.set(LINK, site('Here', 2026))
    await workspace.open(path)
    await first()
    await workspace.writesSettled()
    const typing = path === LINK ? '; kept\n' : TYPED
    during(on, at, () => type(on === 'rename_note' ? NOTE : workspace.documentAt(now) ? now : path, typing))
    await act()
    const plain = (one = '') => one.replace(/\r/g, '')
    expect([meanwhile, plain(text(now))]).toEqual([null, typing + plain(words)])
    await workspace.writesSettled()
    expect(plain(files.get(now))).toBe(typing + plain(words))
  })
  test('opening it while sync still brings it', async () => {
    arriving.listing([COMING])
    await workspace.open(COMING)
    files.set(COMING, '# Coming\n')
    expect(workspace.documentAt(COMING)).toBeNull()
    await workspace.arrived(COMING)
    expect(text(COMING)).toBe('# Coming\n')
    type(COMING)
    await workspace.writesSettled()
    expect(files.get(COMING)).toBe(`${TYPED}# Coming\n`)
  })
})
describe('what cannot finish', () => {
  const asItWas = () => {
    expect([text(PLAN), files.get(PLAN), files.get(IDEA)]).toEqual([FIRST, FIRST, '# Idea\n'])
    expect(steps()).toEqual([])
  }
  const shutsMeanwhile = () => during('snapshot_note', PLAN, () => shutRoots.add(ROOT))
  test('a merge whose note does not reach the disk leaves both notes, and goes through once it does', async () => {
    await workspace.open(PLAN)
    during('write_note', PLAN, () => {
      throw new Error('no room')
    })
    await expect(merge()).rejects.toThrow('is not merged')
    await workspace.writesSettled()
    asItWas()
    await merge()
    expect([text(PLAN)?.split('# Idea').length, files.has(IDEA)]).toEqual([2, false])
  })
  test('a merge whose other note was typed in meanwhile keeps that note and what was typed', async () => {
    await workspace.open(IDEA)
    await workspace.open(PLAN)
    during('snapshot_note', PLAN, () => type(IDEA))
    await expect(merge()).rejects.toThrow('is not merged')
    await workspace.writesSettled()
    expect([text(IDEA), files.get(IDEA)]).toEqual([`${TYPED}# Idea\n`, `${TYPED}# Idea\n`])
    expect([text(PLAN), files.get(PLAN), steps()]).toEqual([FIRST, FIRST, []])
  })
  test('a merge into a note shut meanwhile is one step to undo, also once it is merged again', async () => {
    await workspace.open(PLAN)
    shutsMeanwhile()
    await expect(merge()).rejects.toThrow('half merged')
    expect(steps()).toHaveLength(1)
    shutRoots.clear()
    await merge()
    expect(text(PLAN)?.split('# Idea')).toHaveLength(2)
    await undo()
    await undo()
    asItWas()
  })
  test('a split of a note shut meanwhile is undone whole', async () => {
    await workspace.open(PLAN)
    const before = [...files.keys()]
    shutsMeanwhile()
    await expect(split()).rejects.toThrow()
    shutRoots.clear()
    await undo()
    asItWas()
    expect([...files.keys()].filter((path) => path.endsWith('.md')).sort()).toEqual(
      before.filter((path) => path.endsWith('.md')).sort(),
    )
  })
  test('a merge that rewrote a link in a note shut since loses nothing, and one undo puts the rest back', async () => {
    for (const path of [OTHER, SHUT]) files.set(path, 'see [[Idea]]\n')
    await indexed()
    for (const path of [OTHER, SHUT, IDEA, PLAN]) links.noteSaved(path, files.get(path)!)
    await workspace.open(IDEA)
    during('snapshot_note', IDEA, () => {
      type(IDEA)
      shutRoots.add(`${ROOT}/sub`)
    })
    await expect(merge()).rejects.toThrow('half merged')
    const now = () => [PLAN, OTHER, SHUT].map((path) => files.get(path))
    expect([...now(), text(IDEA)]).toEqual([FIRST, 'see [[Idea]]\n', 'see [[Plan]]\n', `${TYPED}# Idea\n`])
    shutRoots.clear()
    await undo()
    expect([now(), steps()]).toEqual([[FIRST, 'see [[Idea]]\n', 'see [[Idea]]\n'], []])
  })
  test('nothing of a merge, a split or their undo happens in a space shared to be read', async () => {
    await workspace.open(PLAN)
    await merge()
    await workspace.writesSettled()
    const was = [text(PLAN), [...files], steps()]
    shutRoots.add(ROOT)
    await workspace.undoFileAction().catch(() => undefined)
    await workspace.splitAtCaret(3)
    await workspace.mergeInto(NOTE, PLAN)
    await workspace.writesSettled()
    expect([text(PLAN), [...files], steps()]).toEqual(was)
    expect(workspace.documentAt(PLAN)?.dirty).toBe(false)
  })
})
describe('an undo', () => {
  test('writes nothing behind a note opened and typed in while it reads it', async () => {
    await workspace.move(NOTE, HOME)
    await workspace.writesSettled()
    const written: string[] = []
    during('read_note', NOTE, () =>
      during('read_note', NOTE, async () => {
        await workspace.open(NOTE)
        type(NOTE)
      }),
    )
    const real = disk.invoke
    const spy = vi.spyOn(disk, 'invoke').mockImplementation((command, args) => {
      if (command === 'write_note' && args?.path === NOTE) written.push(String(args.content))
      return real(command, args)
    })
    await undo()
    spy.mockRestore()
    expect(text(NOTE)).toBe(`${TYPED}![p](../pics/p.png)\n`)
    expect([...new Set(written)]).toEqual([text(NOTE)])
  })
  test('of a move whose link was written over since keeps a step for the link', async () => {
    await workspace.move(NOTE, HOME)
    await workspace.writesSettled()
    files.set(`${HOME}/Note.md`, 'no picture now\n')
    await undo()
    expect([files.get(NOTE), steps()]).toEqual(['no picture now\n', ['replace']])
    files.set(NOTE, '![p](pics/p.png)\n')
    await undo()
    expect([files.get(NOTE), steps()]).toEqual(['![p](../pics/p.png)\n', []])
  })
  test('of a merge into a note typed in since is refused, and the step stays', async () => {
    await workspace.open(PLAN)
    await merge()
    await workspace.writesSettled()
    type(PLAN)
    const now = text(PLAN)
    await undo()
    expect([text(PLAN), steps().length]).toEqual([now, 1])
  })
})
describe('what another program writes into a closed note while it is changed', () => {
  const ADDED = 'added by another program\n'
  const adds = (on: string) => during(on, PLAN, () => files.set(PLAN, files.get(PLAN)! + ADDED))
  const replaces = (path: string, was: string, words: string) => {
    const from = files.get(path)!.indexOf(was)
    return workspace.replaceInNotes([
      changeOf(path, files.get(path)!, [{ from, to: from + was.length, insert: words }]),
    ])
  }
  const number = () => replaces(PLAN, 'first', '1st')
  test.each([
    ['a replacement', () => Promise.resolve(), 'snapshot_note', number, '1st\n\nsecond\n'],
    ['a merge into it', () => Promise.resolve(), 'snapshot_note', merge, '# Idea'],
    ['the undo of a replacement', number, 'write_note', undo, FIRST],
  ])('stays through %s', async (_what, first, on, change, says) => {
    await first()
    adds(on)
    await change()
    await workspace.writesSettled()
    expect(meanwhile).toBeNull()
    expect(files.get(PLAN)).toContain(ADDED)
    expect(files.get(PLAN)).toContain(says)
  })
  test('is taken in by the note when it is opened before the write lands', async () => {
    during('write_note', PLAN, () => workspace.open(PLAN))
    await number()
    await workspace.writesSettled()
    expect([text(PLAN), files.get(PLAN)]).toEqual(['1st\n\nsecond\n', '1st\n\nsecond\n'])
  })
  test('where the change was made keeps its undo from touching it, and the step stays', async () => {
    await number()
    await replaces(IDEA, 'Idea', 'Thought')
    const notes = workspace.undone.stack.flatMap((one) => (one.kind === 'replace' ? one.notes : []))
    workspace.undone.stack = [{ kind: 'replace', notes }]
    files.set(PLAN, '2nd\n\nsecond\n')
    await undo()
    expect([files.get(PLAN), files.get(IDEA), steps()]).toEqual(['2nd\n\nsecond\n', '# Idea\n', ['replace']])
    files.set(PLAN, '1st\n\nsecond\n')
    await undo()
    expect([files.get(PLAN), steps()]).toEqual([FIRST, []])
  })
})
