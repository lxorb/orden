import '../src/lib/sync-ports'
import { providePort } from '@orden/contracts'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { changeOf } from '@orden/scan/search/replace'
import { writeShortcut } from '@orden/scan/shortcut'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { withLook } from './look'
const { Disk, memoryStorage } = await import('./disk')
const disk = new Disk()
const ROOT = '/space'
const HOME = '/home'
const PLAN = `${ROOT}/Plan.md`
const IDEA = `${ROOT}/Idea.md`
const NOTE = `${ROOT}/sub/Note.md`
const OTHER = `${ROOT}/Other.md`
const SHUT = `${ROOT}/sub/Shut.md`
const readOnly = vi.hoisted(() => new Set<string>())
const shut = (path: string) => [...readOnly].some((root) => path === root || path.startsWith(`${root}/`))
vi.mock('../src/lib/sharing/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/lib/sharing/src/api')>()),
  canWriteAt: (path: string) => !shut(path),
}))
let meanwhile: { on: string; path?: string | undefined; run: () => unknown } | null = null
const typing = (on: string, path: string | undefined, into: string) => {
  meanwhile = { on, path, run: () => type(into, TYPED) }
}
function type(path: string, words: string) {
  const note = workspace.documentAt(path)
  if (!note) throw new Error(`${path} is not open`)
  note.live.edit([{ from: 0, to: 0, insert: words }], { userEvent: 'input' })
}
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
beforeEach(async () => {
  await workspace.writesSettled()
  meanwhile = null
  readOnly.clear()
  providePort('writes.gate', { refuses: (path) => (shut(path) ? 'read' : null), holdsSpaceAt: () => false })
  disk.reset()
  disk.folders.add(ROOT)
  disk.folders.add(HOME)
  disk.folders.add(`${ROOT}/sub`)
  disk.folders.add(`${ROOT}/pics`)
  disk.files.set(PLAN, 'first\n\nsecond\n')
  disk.files.set(IDEA, '# Idea\n')
  disk.files.set(NOTE, '![p](../pics/p.png)\n')
  disk.files.set(`${ROOT}/pics/p.png`, 'png')
  workspace.changeSpaces(() => [
    { id: 's', name: 'Notes', root: ROOT },
    { id: 'h', name: 'Home', root: HOME },
  ])
  workspace.activeSpaceId = 's'
  workspace.tabs = []
  workspace.undone.stack = []
  await workspace.loadTree()
  void startup.shown()
  await links.build(ROOT)
  links.fileAdded('pics/p.png')
})
const text = (path: string) => {
  workspace.documentAt(path)?.flush()
  return workspace.documentAt(path)?.text
}
async function settled(path: string) {
  await workspace.writesSettled()
  expect(disk.files.get(path)).toBe(text(path))
}
describe('what is typed into an open note while it is written to stays, in the note and on disk', () => {
  test('a merge into it', async () => {
    await workspace.open(PLAN)
    typing('snapshot_note', PLAN, PLAN)
    await workspace.mergeInto(IDEA, PLAN)
    expect(text(PLAN)).toContain(`${TYPED}first`)
    expect(text(PLAN)).toContain('# Idea')
    await settled(PLAN)
  })
  test('a split of it', async () => {
    await workspace.open(PLAN)
    typing('snapshot_note', PLAN, PLAN)
    await workspace.splitAtCaret('first\n\n'.length)
    expect(text(PLAN)).toBe(`${TYPED}first\n\n[[second]]\n`)
    await settled(PLAN)
  })
  test('a move into another space that rewrites its links', async () => {
    await workspace.open(NOTE)
    typing('rename_note', undefined, NOTE)
    await workspace.move(NOTE, HOME)
    const moved = `${HOME}/Note.md`
    expect(text(moved)).toBe(`${TYPED}![p](pics/p.png)\n`)
    await settled(moved)
  })
  test('the undo of a merge', async () => {
    await workspace.open(PLAN)
    await workspace.mergeInto(IDEA, PLAN)
    await workspace.writesSettled()
    typing('write_note', IDEA, PLAN)
    await workspace.undoFileAction()
    expect(text(PLAN)).toBe(`${TYPED}first\n\nsecond\n`)
    await settled(PLAN)
  })
  test('the undo of a split', async () => {
    await workspace.open(PLAN)
    await workspace.splitAtCaret('first\n\n'.length)
    await workspace.writesSettled()
    typing('delete_note', undefined, PLAN)
    await workspace.undoFileAction()
    expect(text(PLAN)).toBe(`${TYPED}first\n\nsecond\n`)
    await settled(PLAN)
  })
  test('the undo of a move into another space', async () => {
    await workspace.open(NOTE)
    await workspace.move(NOTE, HOME)
    await workspace.writesSettled()
    typing('write_note', NOTE, NOTE)
    await workspace.undoFileAction()
    expect(text(NOTE)).toBe(`${TYPED}![p](../pics/p.png)\n`)
    await settled(NOTE)
  })
  const PULLED = 'first\n\nsecond, from the other device\n'
  test('taking the other device’s copy of a clash', async () => {
    await workspace.open(PLAN)
    typing('write_note', PLAN, PLAN)
    await record.settle({ path: PLAN, id: 'n', version: 2, theirs: PULLED, at: 1 }, 'theirs')
    expect(text(PLAN)).toBe(`${TYPED}${PULLED}`)
    await settled(PLAN)
  })
  test('keeping both copies of a web shortcut', async () => {
    const LINK = `${ROOT}/Site.url`
    const site = (title: string, year: number) => writeShortcut('https://example.com/', title, new Date(year, 0))
    disk.files.set(LINK, site('Here', 2026))
    await workspace.open(LINK)
    meanwhile = { on: 'write_note', path: LINK, run: () => type(LINK, '; kept\n') }
    await record.settle({ path: LINK, id: 'n', version: 2, theirs: site('There', 2025), at: 1 }, 'both')
    expect(text(LINK)).toBe(`; kept\n${site('Here', 2025).replace(/\r/g, '')}`)
    await workspace.writesSettled()
    expect(disk.files.get(LINK)?.replace(/\r/g, '')).toBe(text(LINK))
  })
  test('a note opened while sync was still bringing it', async () => {
    const COMING = `${ROOT}/Coming.md`
    arriving.listing([COMING])
    await workspace.open(COMING)
    disk.files.set(COMING, '# Coming\n')
    expect(workspace.documentAt(COMING)).toBeNull()
    await workspace.arrived(COMING)
    expect(text(COMING)).toBe('# Coming\n')
    type(COMING, TYPED)
    await settled(COMING)
  })
})
describe('a merge that cannot finish puts its note back as it was, and a split leaves one undo step', () => {
  const ORIGINAL = 'first\n\nsecond\n'
  const notes = () => [...disk.files.keys()].filter((path) => path.endsWith('.md')).sort()
  test('a merge whose note is not on disk yet leaves the note it came from', async () => {
    await workspace.open(PLAN)
    meanwhile = {
      on: 'write_note',
      path: PLAN,
      run: () => {
        throw new Error('no room')
      },
    }
    await expect(workspace.mergeInto(IDEA, PLAN)).rejects.toThrow('is not merged')
    expect(disk.files.get(IDEA)).toBe('# Idea\n')
    expect(text(PLAN)).toBe(ORIGINAL)
    expect(workspace.undone.stack).toEqual([])
    await settled(PLAN)
    await workspace.mergeInto(IDEA, PLAN)
    expect(text(PLAN)?.split('# Idea')).toHaveLength(2)
    expect(disk.files.has(IDEA)).toBe(false)
  })
  test('a merge whose note became read-only meanwhile', async () => {
    await workspace.open(PLAN)
    meanwhile = { on: 'snapshot_note', path: PLAN, run: () => void readOnly.add(ROOT) }
    await expect(workspace.mergeInto(IDEA, PLAN)).rejects.toThrow('half merged')
    expect(workspace.undone.stack).toHaveLength(1)
    readOnly.clear()
    await workspace.undoFileAction()
    expect(text(PLAN)).toBe(ORIGINAL)
    await settled(PLAN)
    expect(disk.files.get(IDEA)).toBe('# Idea\n')
  })
  test('a merge stopped by a shut target, merged again once it opens and undone twice, leaves both notes as they were', async () => {
    await workspace.open(PLAN)
    meanwhile = { on: 'snapshot_note', path: PLAN, run: () => void readOnly.add(ROOT) }
    await expect(workspace.mergeInto(IDEA, PLAN)).rejects.toThrow('half merged')
    readOnly.clear()
    await workspace.mergeInto(IDEA, PLAN)
    expect(text(PLAN)?.split('# Idea')).toHaveLength(2)
    await workspace.undoFileAction()
    await workspace.undoFileAction()
    await workspace.writesSettled()
    expect(disk.files.get(PLAN)).toBe(ORIGINAL)
    expect(disk.files.get(IDEA)).toBe('# Idea\n')
    expect(text(PLAN)).toBe(ORIGINAL)
    expect(workspace.undone.stack).toEqual([])
  })
  test('a merge whose other note was typed in meanwhile keeps that note and what was typed', async () => {
    await workspace.open(IDEA)
    await workspace.open(PLAN)
    typing('snapshot_note', PLAN, IDEA)
    await expect(workspace.mergeInto(IDEA, PLAN)).rejects.toThrow('is not merged')
    expect(text(IDEA)).toBe(`${TYPED}# Idea\n`)
    await settled(IDEA)
    expect(text(PLAN)).toBe(ORIGINAL)
    expect(workspace.undone.stack).toEqual([])
    await settled(PLAN)
  })
  test('a split whose note became read-only meanwhile', async () => {
    await workspace.open(PLAN)
    const before = notes()
    meanwhile = { on: 'snapshot_note', path: PLAN, run: () => void readOnly.add(ROOT) }
    await expect(workspace.splitAtCaret('first\n\n'.length)).rejects.toThrow()
    readOnly.clear()
    await workspace.undoFileAction()
    expect(text(PLAN)).toBe(ORIGINAL)
    await settled(PLAN)
    expect(notes()).toEqual(before)
  })
  test('an undo that reads a closed note writes nothing behind it when it is opened and typed in meanwhile', async () => {
    await workspace.move(NOTE, HOME)
    await workspace.writesSettled()
    const written: string[] = []
    const opening = async () => {
      await workspace.open(NOTE)
      type(NOTE, TYPED)
    }
    meanwhile = {
      on: 'read_note',
      path: NOTE,
      run: () => (meanwhile = { on: 'read_note', path: NOTE, run: opening }),
    }
    const write = disk.invoke
    disk.invoke = (command: string, args?: Record<string, unknown>) => {
      if (command === 'write_note' && args?.path === NOTE) written.push(String(args.content))
      return write(command, args)
    }
    await workspace.undoFileAction()
    disk.invoke = write
    expect(text(NOTE)).toBe(`${TYPED}![p](../pics/p.png)\n`)
    expect(written.filter((one) => !one.startsWith(TYPED))).toEqual([])
    await settled(NOTE)
  })
  test('an undo of a move whose link was written over since says so and keeps a step for the link', async () => {
    await workspace.move(NOTE, HOME)
    await workspace.writesSettled()
    disk.files.set(`${HOME}/Note.md`, 'no picture now\n')
    await workspace.undoFileAction()
    expect(disk.files.get(NOTE)).toBe('no picture now\n')
    expect(workspace.undone.stack.map((one) => one.kind)).toEqual(['replace'])
    disk.files.set(NOTE, '![p](pics/p.png)\n')
    await workspace.undoFileAction()
    expect(disk.files.get(NOTE)).toBe('![p](../pics/p.png)\n')
    expect(workspace.undone.stack).toEqual([])
  })
  test('an undo of a merge into a note typed in since is refused, and the note and the step stay', async () => {
    await workspace.open(PLAN)
    await workspace.mergeInto(IDEA, PLAN)
    await workspace.writesSettled()
    type(PLAN, TYPED)
    const now = text(PLAN)
    await workspace.undoFileAction()
    expect(text(PLAN)).toBe(now)
    expect(workspace.undone.stack).toHaveLength(1)
  })
})
describe('a merge whose target cannot be put back leaves one undo step', () => {
  const ORIGINAL = 'first\n\nsecond\n'
  test('with links rewritten in notes one of which is shut, nothing is lost and one undo puts the rest back', async () => {
    for (const path of [OTHER, SHUT]) disk.files.set(path, 'see [[Idea]]\n')
    await workspace.loadTree()
    await links.build(ROOT)
    for (const path of [OTHER, SHUT]) links.noteSaved(path, 'see [[Idea]]\n')
    links.noteSaved(IDEA, '# Idea\n')
    links.noteSaved(PLAN, 'first\n\nsecond\n')
    await workspace.open(IDEA)
    meanwhile = {
      on: 'snapshot_note',
      path: IDEA,
      run: () => {
        type(IDEA, TYPED)
        readOnly.add(`${ROOT}/sub`)
      },
    }
    await expect(workspace.mergeInto(IDEA, PLAN)).rejects.toThrow('half merged')
    expect(disk.files.get(PLAN)).toBe(ORIGINAL)
    expect(disk.files.get(OTHER)).toBe('see [[Idea]]\n')
    expect(disk.files.get(SHUT)).toBe('see [[Plan]]\n')
    expect(text(IDEA)).toBe(`${TYPED}# Idea\n`)
    readOnly.clear()
    await workspace.undoFileAction()
    await workspace.writesSettled()
    expect(disk.files.get(SHUT)).toBe('see [[Idea]]\n')
    expect(disk.files.get(PLAN)).toBe(ORIGINAL)
    expect(disk.files.get(OTHER)).toBe('see [[Idea]]\n')
    expect(workspace.undone.stack).toEqual([])
  })
})
describe('in a space shared to be read', () => {
  test('a merge, a split and their undo are refused whole, and the open note is left as it was', async () => {
    await workspace.open(PLAN)
    await workspace.mergeInto(IDEA, PLAN)
    await workspace.writesSettled()
    const merged = text(PLAN)
    const files = [...disk.files.entries()].sort()
    readOnly.add(ROOT)
    await workspace.undoFileAction().catch(() => undefined)
    await workspace.splitAtCaret(3)
    await workspace.mergeInto(NOTE, PLAN)
    await workspace.writesSettled()
    expect(text(PLAN)).toBe(merged)
    expect(workspace.documentAt(PLAN)?.dirty).toBe(false)
    expect([...disk.files.entries()].sort()).toEqual(files)
    expect(workspace.undone.stack).toHaveLength(1)
  })
})
describe('what somebody else writes into a closed note while it is changed', () => {
  const ADDED = 'added by another program\n'
  const adds = (on: string, path: string, words = ADDED) => {
    meanwhile = { on, path, run: () => void disk.files.set(path, `${disk.files.get(path) ?? ''}${words}`) }
  }
  const replaces = (path: string, was: string, words: string) => {
    const at = (disk.files.get(path) ?? '').indexOf(was)
    return workspace.replaceInNotes([
      changeOf(path, disk.files.get(path) ?? '', [{ from: at, to: at + was.length, insert: words }]),
    ])
  }
  const CHANGES: [string, () => Promise<unknown>, string][] = [
    ['a replacement', () => replaces(PLAN, 'first', '1st'), '1st\n\nsecond\n'],
    ['a merge into it', () => workspace.mergeInto(IDEA, PLAN), '# Idea'],
    [
      'the undo of a replacement',
      async () => {
        meanwhile = null
        await replaces(PLAN, 'first', '1st')
        adds('write_note', PLAN)
        await workspace.undoFileAction()
      },
      'first\n\nsecond\n',
    ],
  ]
  test.each(CHANGES)('stays through %s', async (_what, change, says) => {
    adds('snapshot_note', PLAN)
    await change()
    await workspace.writesSettled()
    expect(meanwhile).toBeNull()
    expect(disk.files.get(PLAN)).toContain(ADDED)
    expect(disk.files.get(PLAN)).toContain(says)
  })
  test('is taken in by the note when it is opened before the write lands', async () => {
    meanwhile = { on: 'write_note', path: PLAN, run: () => workspace.open(PLAN) }
    await replaces(PLAN, 'first', '1st')
    await workspace.writesSettled()
    expect(text(PLAN)).toBe('1st\n\nsecond\n')
    await settled(PLAN)
  })
  test('where the change was made keeps its undo from touching it, and the step stays', async () => {
    await replaces(PLAN, 'first', '1st')
    await replaces(IDEA, 'Idea', 'Thought')
    workspace.undone.stack = [
      { kind: 'replace', notes: workspace.undone.stack.flatMap((one) => (one.kind === 'replace' ? one.notes : [])) },
    ]
    disk.files.set(PLAN, '2nd\n\nsecond\n')
    await workspace.undoFileAction()
    expect(disk.files.get(PLAN)).toBe('2nd\n\nsecond\n')
    expect(disk.files.get(IDEA)).toBe('# Idea\n')
    expect(workspace.undone.stack).toHaveLength(1)
    disk.files.set(PLAN, '1st\n\nsecond\n')
    await workspace.undoFileAction()
    expect(disk.files.get(PLAN)).toBe('first\n\nsecond\n')
    expect(workspace.undone.stack).toEqual([])
  })
})
test('nothing writes an open note’s path behind its document', () => {
  const LIB = join(import.meta.dirname, '../src/lib')
  const sources = (folder: string): string[] =>
    readdirSync(folder).flatMap((name) => {
      const path = join(folder, name)
      if (statSync(path).isDirectory()) return sources(path)
      return /\.(ts|svelte)$/.test(name) && !name.includes('.test.') ? [path] : []
    })
  const all = sources(LIB).map((path) => ({ at: relative(LIB, path), text: readFileSync(path, 'utf8') }))
  expect(all.filter((one) => /\.reload\([^,()]+,/.test(one.text)).map((one) => one.at)).toEqual([])
  const workspaceWriters = all
    .filter((one) => one.at.startsWith('workspace/') && /\bwriteFile\(/.test(one.text))
    .map((one) => one.at)
  expect(workspaceWriters).toEqual(['workspace/src/placing.ts'])
})
