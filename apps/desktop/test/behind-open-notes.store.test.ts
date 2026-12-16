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
const readOnly = vi.hoisted(() => new Set<string>())
const shut = (path: string) => [...readOnly].some((root) => path === root || path.startsWith(`${root}/`))
vi.mock('../src/lib/sharing/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/lib/sharing/src/api')>()),
  canWriteAt: (path: string) => !shut(path),
}))
let typing: { on: string; path?: string; into: string; words: string } | null = null
function type(path: string, words: string) {
  const note = workspace.documentAt(path)
  if (!note) throw new Error(`${path} is not open`)
  note.live.edit([{ from: 0, to: 0, insert: words }], { userEvent: 'input' })
}
providePort('backend.web', {
  invoke: async <T>(command: string, args?: Record<string, unknown>) => {
    const meant = typing
    if (meant?.on === command && (meant.path === undefined || args?.path === meant.path)) {
      typing = null
      type(meant.into, meant.words)
    }
    if (command === 'path_exists') return (disk.spelled(String(args?.path)) !== null) as T
    return disk.invoke(command, args) as Promise<T>
  },
})
vi.stubGlobal('localStorage', memoryStorage())
const { workspace, acrossStarting } = await import('../src/lib/workspace/src/api')
await (await acrossStarting()).startAcross()
const { links } = await import('../src/lib/link-index/src/api')
await import('../src/lib/features')
const { startup } = await import('../src/lib/launch/src/api')
const TYPED = 'typed meanwhile '
beforeEach(async () => {
  await workspace.writesSettled()
  typing = null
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
const text = (path: string) => workspace.documentAt(path)?.text
async function settled(path: string) {
  await workspace.writesSettled()
  expect(disk.files.get(path)).toBe(text(path))
}
describe('what is typed into an open note while it is written to stays, in the note and on disk', () => {
  test('a merge into it', async () => {
    await workspace.open(PLAN)
    typing = { on: 'snapshot_note', path: PLAN, into: PLAN, words: TYPED }
    await workspace.mergeInto(IDEA, PLAN)
    expect(text(PLAN)).toContain(`${TYPED}first`)
    expect(text(PLAN)).toContain('# Idea')
    await settled(PLAN)
  })
  test('a split of it', async () => {
    await workspace.open(PLAN)
    typing = { on: 'snapshot_note', path: PLAN, into: PLAN, words: TYPED }
    await workspace.splitAtCaret('first\n\n'.length)
    expect(text(PLAN)).toBe(`${TYPED}first\n\n[[second]]\n`)
    await settled(PLAN)
  })
  test('a move into another space that rewrites its links', async () => {
    await workspace.open(NOTE)
    typing = { on: 'rename_note', into: NOTE, words: TYPED }
    await workspace.move(NOTE, HOME)
    const moved = `${HOME}/Note.md`
    expect(text(moved)).toBe(`${TYPED}![p](pics/p.png)\n`)
    await settled(moved)
  })
  test('the undo of a merge', async () => {
    await workspace.open(PLAN)
    await workspace.mergeInto(IDEA, PLAN)
    await workspace.writesSettled()
    typing = { on: 'write_note', path: IDEA, into: PLAN, words: TYPED }
    await workspace.undoFileAction()
    expect(text(PLAN)).toBe(`${TYPED}first\n\nsecond\n`)
    await settled(PLAN)
  })
  test('the undo of a split', async () => {
    await workspace.open(PLAN)
    await workspace.splitAtCaret('first\n\n'.length)
    await workspace.writesSettled()
    typing = { on: 'delete_note', into: PLAN, words: TYPED }
    await workspace.undoFileAction()
    expect(text(PLAN)).toBe(`${TYPED}first\n\nsecond\n`)
    await settled(PLAN)
  })
  test('the undo of a move into another space', async () => {
    await workspace.open(NOTE)
    await workspace.move(NOTE, HOME)
    await workspace.writesSettled()
    typing = { on: 'write_note', path: NOTE, into: NOTE, words: TYPED }
    await workspace.undoFileAction()
    expect(text(NOTE)).toBe(`${TYPED}![p](../pics/p.png)\n`)
    await settled(NOTE)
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
  expect(all.filter((one) => /\breload\(\w+, \w+\)/.test(one.text)).map((one) => one.at)).toEqual([
    'sync-mirror/src/record.svelte.ts',
    'sync-ports.ts',
    'sync-store/src/sync.svelte.ts',
    'workspace/src/workspace.svelte.ts',
  ])
  const workspaceWriters = all
    .filter((one) => one.at.startsWith('workspace/') && /\bwriteFile\(/.test(one.text))
    .map((one) => one.at)
  expect(workspaceWriters).toEqual(['workspace/src/composing.ts', 'workspace/src/placing.ts'])
  const composing = all.find((one) => one.at === 'workspace/src/composing.ts')?.text ?? ''
  expect(composing.match(/\bwriteFile\(/g)).toHaveLength(1)
  expect(composing.indexOf('writeFile(')).toBeLessThan(composing.indexOf('export interface Composes'))
})
