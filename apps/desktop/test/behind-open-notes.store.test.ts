import '../src/lib/sync-ports'
import { providePort } from '@orden/contracts'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { beforeEach, describe, expect, test, vi } from 'vitest'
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
  invoke: async <T>(command: string, args?: Record<string, unknown>) => {
    const meant = meanwhile
    if (meant?.on === command && (meant.path === undefined || args?.path === meant.path)) {
      meanwhile = null
      await meant.run()
    }
    if (command === 'path_exists') return (disk.spelled(String(args?.path)) !== null) as T
    return disk.invoke(command, args) as Promise<T>
  },
})
vi.stubGlobal('localStorage', memoryStorage())
const { workspace, acrossStarting } = await import('../src/lib/workspace/src/api')
await (await acrossStarting()).startAcross()
const { links } = await import('../src/lib/link-index/src/api')
const { joinLast } = await import('../src/lib/file-undo/src/api')
await import('../src/lib/features')
const { startup } = await import('../src/lib/launch/src/api')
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
  workspace.spaces = [
    { id: 's', name: 'Notes', root: ROOT },
    { id: 'h', name: 'Home', root: HOME },
  ]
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
    expect(disk.files.get(IDEA)).toBe('# Idea\n')
    readOnly.clear()
    await expect(workspace.mergeInto(IDEA, PLAN)).rejects.toThrow('half merged')
    expect(disk.files.get(IDEA)).toBe('# Idea\n')
    await workspace.undoFileAction()
    expect(text(PLAN)).toBe(ORIGINAL)
    await settled(PLAN)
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
    expect(text(NOTE)).toBe(`${TYPED}![p](pics/p.png)\n`)
    expect(written.filter((one) => one.includes('../pics'))).toEqual([])
    await settled(NOTE)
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
describe('a merge left half done, its target shut meanwhile, is merged again only after its undo', () => {
  const ORIGINAL = 'first\n\nsecond\n'
  const halfMerge = async () => {
    await workspace.open(IDEA)
    meanwhile = {
      on: 'snapshot_note',
      path: IDEA,
      run: () => {
        type(IDEA, TYPED)
        readOnly.add(ROOT)
      },
    }
    await expect(workspace.mergeInto(IDEA, PLAN)).rejects.toThrow('half merged')
    readOnly.clear()
  }
  const doubled = () => (disk.files.get(PLAN) ?? '').split('# Idea').length > 2
  test('even when a change of the target is joined after it', async () => {
    await halfMerge()
    const half = disk.files.get(PLAN) ?? ''
    expect(await workspace.writeNoteText(PLAN, half, `${half}more\n`)).toBe(true)
    await joinLast(workspace.undone)
    await workspace.mergeInto(IDEA, PLAN).catch(() => undefined)
    expect(doubled()).toBe(false)
    await workspace.undoFileAction()
    await workspace.undoFileAction()
    await workspace.writesSettled()
    expect(disk.files.get(PLAN)).toBe(ORIGINAL)
  })
  test('even when it was recorded with other steps as one', async () => {
    await workspace.undone.step(async () => {
      workspace.undone.record({ kind: 'import', paths: [], wrote: {} })
      await halfMerge()
    })
    expect(workspace.undone.last?.kind).toBe('many')
    await workspace.mergeInto(IDEA, PLAN).catch(() => undefined)
    expect(doubled()).toBe(false)
  })
  test.each([
    ['its target', PLAN, `${ROOT}/Plan2.md`],
    ['the note it came from', IDEA, `${ROOT}/Idea2.md`],
  ])('even when %s is renamed after it', async (_, renamed, now) => {
    await halfMerge()
    await workspace.rename(renamed, now.slice(ROOT.length + 1))
    expect(disk.files.has(now)).toBe(true)
    const from = renamed === IDEA ? now : IDEA
    const into = renamed === PLAN ? now : PLAN
    await workspace.mergeInto(from, into).catch(() => undefined)
    expect((disk.files.get(into) ?? '').split('# Idea')).toHaveLength(2)
    expect(disk.files.has(from)).toBe(true)
    await workspace.undoFileAction()
    await workspace.undoFileAction()
    await workspace.writesSettled()
    expect(disk.files.get(PLAN)).toBe(ORIGINAL)
  })
  test('and a move heard from outside carries it along', async () => {
    const step = {
      kind: 'replace' as const,
      notes: [{ path: PLAN, content: '', after: '', edits: [] }],
      merging: { from: IDEA, into: PLAN },
    }
    workspace.undone.record(step)
    await workspace.undone.moved(PLAN, `${HOME}/Plan.md`)
    expect(step.merging).toEqual({ from: IDEA, into: `${HOME}/Plan.md` })
  })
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
test('nothing writes an open note’s path behind its document', () => {
  const LIB = join(import.meta.dirname, '../src/lib')
  const sources = (folder: string): string[] =>
    readdirSync(folder).flatMap((name) => {
      const path = join(folder, name)
      if (statSync(path).isDirectory()) return sources(path)
      return /\.(ts|svelte)$/.test(name) && !name.includes('.test.') ? [path] : []
    })
  const all = sources(LIB).map((path) => ({ at: relative(LIB, path), text: readFileSync(path, 'utf8') }))
  expect(all.filter((one) => /\.reload\([^,()]+,/.test(one.text)).map((one) => one.at)).toEqual([
    'sync-mirror/src/record.svelte.ts',
    'sync-ports.ts',
    'sync-store/src/sync.svelte.ts',
    'workspace/src/workspace.svelte.ts',
  ])
  const workspaceWriters = all
    .filter((one) => one.at.startsWith('workspace/') && /\bwriteFile\(/.test(one.text))
    .map((one) => one.at)
  expect(workspaceWriters).toEqual(['workspace/src/placing.ts', 'workspace/src/write-at.ts'])
})
