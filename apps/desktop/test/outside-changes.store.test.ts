import { describe, expect, onTestFinished, test, vi } from 'vitest'
import { disk, machine } from './machine'
import type { Saved } from '../src/lib/link-index/src/api'
import type { Share } from '../src/lib/platform/src/api'

const versions: string[] = []
const writes: string[] = []
vi.mock('../src/lib/platform/src/tauri', () =>
  machine({
    invoke: (command: string, args?: Record<string, unknown>) => {
      if (command === 'snapshot_note') versions.push(String(args?.content))
      if (command === 'write_note') writes.push(String(args?.content))
      return disk.invoke(command, args)
    },
  }),
)
const { files } = disk
const { workspace } = await import('../src/lib/workspace/src/api')
await import('../src/lib/workspace-ports')
await (await import('../src/lib/workspace/src/across')).startAcross()
const { heardChange } = await import('../src/lib/workspace/src/outside.svelte')
const { inFlight } = await import('../src/lib/file-ops/src/late')
const { marksFromOutside, paperEdition } = await import('../src/lib/pdf/src/api')
const N = '/s/n.md'
const holdSpaces = (...spaces: { id: string; name: string; root: string }[]) => workspace.changeSpaces(() => spaces)
async function fresh(holds: Record<string, string>) {
  await workspace.writesSettled()
  disk.reset()
  disk.folders.add('/s')
  for (const [path, words] of Object.entries(holds)) files.set(path, words)
  workspace.tabs = []
  workspace.closed.stack = []
  holdSpaces({ id: 'S', name: 's', root: '/s' })
  workspace.activeSpaceId = 'S'
  await workspace.loadTree()
  versions.length = 0
  writes.length = 0
}
async function opened(words: string, path = N) {
  await fresh({ [path]: words })
  await workspace.open(path)
  const tab = workspace.active!
  await tab.note.lastSeenIn()
  return tab
}
function typed(words: string) {
  const live = workspace.active!.note.live!
  live.edit([{ from: live.text.length, to: live.text.length, insert: words }], { userEvent: 'input' })
}
const stat = { size: 1, mtime: 1, id: null, dir: false }
const modified = (path = N) => heardChange({ kind: 'modified', path, ...stat })
const created = (path: string) => heardChange({ kind: 'created', path, ...stat })
const removed = (path = N) => heardChange({ kind: 'removed', path, dir: false, id: null })
const renamed = (from: string, path: string) => heardChange({ kind: 'renamed', from, path, ...stat })
const last = () => workspace.closed.stack.at(-1)?.draft
const hearing = async (act: () => Promise<unknown>) => {
  const heard: string[] = []
  const stop = workspace.fileOps.follow((op) => heard.push(op.op))
  await act()
  stop()
  return heard
}

describe('a file another program wrote', () => {
  test.each([true, false])('takes in what is typed in its note, the change heard first: %s', async (heard) => {
    const { note } = await opened('one\n\ntwo\n')
    typed('typed\n')
    files.set(N, 'THEIRS\n\none\n\ntwo\n')
    if (heard) await modified()
    await workspace.writesSettled()
    const both = 'THEIRS\n\none\n\ntwo\ntyped\n'
    expect([files.get(N), note.text, note.dirty]).toEqual([both, both, false])
  })
  test('keeps both where both wrote one line', async () => {
    const { note } = await opened('one\n')
    files.set(N, 'one from outside\n')
    note.live!.edit([{ from: 0, to: 3, insert: 'one from me' }], { userEvent: 'input' })
    await workspace.writeNow()
    expect(files.get(N)).toContain('outside')
    expect(files.get(N)).toContain('from me')
  })
  test('is read into a tab with nothing typed, and nothing is written, nor for this window’s own write said back', async () => {
    const { note } = await opened('mine\n')
    files.set(N, 'mine\nAND THEIRS\n')
    await modified()
    expect([note.text, note.dirty]).toEqual(['mine\nAND THEIRS\n', false])
    await workspace.writesSettled()
    expect(writes).toEqual([])
    typed('typed\n')
    await workspace.writesSettled()
    writes.length = 0
    const { revision } = note
    await modified()
    await workspace.writesSettled()
    expect([note.revision, writes]).toEqual([revision, []])
  })
  test('is written, not merged, when only its Windows line endings differ', async () => {
    await opened('one\r\ntwo\r\n')
    typed('three\n')
    await workspace.writeNow()
    expect([files.get(N), versions[0]]).toEqual(['one\r\ntwo\r\nthree\r\n', 'one\r\ntwo\r\n'])
  })
})
describe('a file that went', () => {
  test.each([true, false])(
    'does not come back, and what was typed in its note stays as a draft, heard: %s',
    async (heard) => {
      const { note } = await opened('mine\n')
      typed('typed\n')
      files.delete(N)
      if (heard) await removed()
      await workspace.writesSettled()
      expect([files.has(N), note.path, note.text]).toEqual([false, null, 'mine\ntyped\n'])
    },
  )
  test('by the reader’s delete does not come back for a key still owed', async () => {
    await opened('x\n')
    typed('typed\n')
    await workspace.remove(N, false)
    await workspace.writesSettled()
    expect(files.has(N)).toBe(false)
  })
  test('closes a tab with nothing typed in it, and all that is kept by its path is there when it returns', async () => {
    await opened('n\n')
    workspace.folderIcons.set(N, 'star')
    await removed()
    expect(workspace.active?.path).toBe(N)
    files.delete(N)
    expect(await hearing(removed)).toEqual([])
    expect([workspace.tabs, workspace.folderIcons.iconOf(N)]).toEqual([[], 'star'])
    files.set(N, 'n\n')
    await workspace.reopenClosed()
    expect(workspace.active?.path).toBe(N)
  })
  test('closes a note that holds only others’ words besides', async () => {
    const { note } = await opened('mine\n')
    files.delete(N)
    note.live!.arrived([{ from: 0, to: 0, insert: 'theirs ' }])
    await workspace.writesSettled()
    expect([workspace.tabs, note.dirty, files.has(N)]).toEqual([[], false, false])
    expect(last()).toMatchObject({ path: N, doc: '', dirty: false })
  })
})
describe('a tab closed right after the last key', () => {
  const close = async () => {
    workspace.close(workspace.active!.id)
    await workspace.writesSettled()
  }
  const reopen = async () => {
    await workspace.reopenClosed()
    await workspace.writesSettled()
  }
  test.each([
    ['a folder’s own note, made by its first words', '/s/Proj/other.md', '/s/Proj/Proj.md'],
    ['a note the list leaves out', '/s/.hidden/n.md', '/s/.hidden/n.md'],
  ])('writes the words of %s', async (_what, there, path) => {
    await fresh({ [there]: 'x\n' })
    if (there === path) await workspace.open(path)
    else await workspace.openRow('/s/Proj')
    const tab = workspace.tabs.find((one) => one.path === path)!
    tab.note.replace('typed\n')
    workspace.close(tab.id)
    await workspace.writesSettled()
    expect(files.get(path)).toBe('typed\n')
  })
  test('reopens from its file, with what others wrote there since, and writes nothing', async () => {
    await opened('# a\n')
    typed('typed\n')
    await close()
    expect(last()).toMatchObject({ dirty: false, doc: '' })
    files.set(N, '# a\ntyped\nTHEIRS\n')
    writes.length = 0
    await reopen()
    expect([workspace.active?.note.text, files.get(N), writes]).toEqual([
      '# a\ntyped\nTHEIRS\n',
      '# a\ntyped\nTHEIRS\n',
      [],
    ])
  })
  test('has all its words when it comes back before they are written', async () => {
    const tab = await opened('# a\n')
    typed('typed\n')
    workspace.close(tab.id)
    await reopen()
    expect([workspace.active?.note.text, files.get(N)]).toEqual(['# a\ntyped\n', '# a\ntyped\n'])
  })
  test.each([true, false])(
    'keeps words no disk took, though the file goes, and gives them back as a draft, heard: %s',
    async (heard) => {
      const tab = await opened('old\n')
      disk.unreadable.add(N)
      typed('PRECIOUS\n')
      workspace.close(tab.id)
      await vi.waitFor(() => expect(last()).toMatchObject({ dirty: true, doc: 'old\nPRECIOUS\n' }))
      disk.unreadable.clear()
      files.delete(N)
      if (heard) await removed()
      else await workspace.fileGone(N, 'file')
      await reopen()
      expect(workspace.tabs.at(-1)?.note).toMatchObject({ path: null, text: 'old\nPRECIOUS\n' })
      expect(files.has(N)).toBe(false)
    },
  )
  test('keeps words that never landed through a write of another document there, and they go in over a version', async () => {
    await fresh({ [N]: 'old\n' })
    const draft = { kind: 'note', path: N, name: 'n.md', doc: 'old\nPRECIOUS\n', dirty: true, cursor: 0, scroll: 0 }
    const { focusedId: paneId } = workspace.panes
    workspace.closed.stack = [
      { paneId, at: 0, draft: { ...draft, kind: 'note', share: 'a document long gone' as Share } },
    ]
    await workspace.open(N)
    typed('THEIRS\n')
    await workspace.writesSettled()
    expect(last()?.doc).toContain('PRECIOUS')
    workspace.tabs = []
    workspace.closed.stack = [{ paneId, at: 0, draft: { ...draft, kind: 'note' } }]
    await reopen()
    expect(workspace.active?.note.text).toContain('PRECIOUS')
    expect(files.get(N)).toContain('PRECIOUS')
    expect(versions).toContain('old\nTHEIRS\n')
  })
})
describe('a file renamed', () => {
  test('by another program takes its tab along, also to where it was once moved from here, and a key lands there', async () => {
    const tab = await opened('mine\n')
    await workspace.rename(N, 'm.md')
    await workspace.rename('/s/m.md', 'n.md')
    files.delete(N)
    files.set('/s/m.md', 'mine\n')
    await renamed(N, '/s/m.md')
    expect(tab.path).toBe('/s/m.md')
    typed('typed\n')
    await workspace.writesSettled()
    expect(Object.fromEntries(files)).toEqual({ '/s/m.md': 'mine\ntyped\n' })
  })
  test.each([
    ['by the watch', () => renamed(N, '/s/m.md')],
    [
      'through another window',
      () => workspace.fileOps.tell({ op: 'moved', from: N, to: '/s/m.md', kind: 'file', root: '/s', heard: true }),
    ],
  ])('here and said back %s leaves its one step to undo', async (_how, saidBack) => {
    await fresh({ [N]: 'x\n' })
    await workspace.rename(N, 'm.md')
    await saidBack()
    await workspace.undoFileAction()
    expect([...files.keys()]).toEqual([N])
  })
  test('with seventy more in one burst goes back with them all', async () => {
    const paths = Array.from({ length: 70 }, (_, at) => `/s/n${String(at)}.md`)
    await fresh({ ...Object.fromEntries(paths.map((path) => [path, 'n\n'])), '/s/in/keep.md': 'k\n' })
    await workspace.moveMany(paths, '/s/in', false, true)
    for (const path of paths) await renamed(path, `/s/in/${path.slice(3)}`)
    await workspace.undoFileAction()
    expect(paths.filter((path) => !files.has(path))).toEqual([])
  })
  test('here and still under way is not taken for another program’s', async () => {
    await fresh({ '/s/m.md': 'w\n' })
    const heard = await hearing(() =>
      inFlight(N, async () => {
        files.set(N, 'w\n')
        files.delete('/s/m.md')
        await renamed('/s/m.md', N)
      }),
    )
    expect(heard).toEqual([])
  })
})
test('a save tells what was typed here apart from what arrived in the same note meanwhile', async () => {
  const { links } = await import('../src/lib/link-index/src/api')
  const { note } = await opened('one\n')
  const heard: unknown[] = []
  const words = (by: Saved) => (typeof by === 'string' ? by : { ...by, before: by.before?.toString() })
  onTestFinished(links.hearSaves((_path, content, by) => heard.push([content, words(by)])))
  typed('typed\n')
  note.live!.arrived([{ from: 0, to: 3, insert: 'ONE' }])
  await workspace.writeNow()
  await workspace.writesSettled()
  expect(heard).toEqual([['ONE\ntyped\n', { before: 'ONE\n', after: 'ONE\ntyped\n' }]])
})
test("another program's change counts as made on this device, open or not, and one sync brings does not", async () => {
  const { links } = await import('../src/lib/link-index/src/api')
  const { needPort } = await import('@orden/contracts')
  await import('../src/lib/sync-ports')
  const [shut, moved] = ['/s/shut.md', '/s/moved.md']
  await fresh({ [N]: 'one\n', [shut]: 'one\n' })
  await workspace.open(N)
  const heard: unknown[] = []
  onTestFinished(links.hearSaves((path, _content, by) => heard.push([path, by])))
  onTestFinished(workspace.fileOps.follow((op) => heard.push([op.op, op.arrived ?? false])))
  for (const path of [N, shut]) {
    files.set(path, 'theirs\n')
    await modified(path)
  }
  const moves = async (from: string, to: string) => {
    files.set(to, files.get(from) ?? '')
    files.delete(from)
    return [from, to] as const
  }
  await renamed(...(await moves(shut, moved)))
  await needPort('sync.workspace').fileMoved(...(await moves(moved, shut)), 'file')
  expect(heard).toEqual([
    [N, 'here'],
    [shut, 'here'],
    ['moved', false],
    [moved, 'here'],
    ['moved', true],
    [shut, 'arrived'],
  ])
})
test('what others wrote is still theirs in the copy another program made of it, for sync too', async () => {
  const { reachedAs } = await import('../src/lib/sharing/src/api')
  const { needPort } = await import('@orden/contracts')
  await import('../src/lib/sync-ports')
  const [theirs, copy] = ['/s/Theirs.md', '/t/Theirs.md']
  await fresh({ [theirs]: 'theirs\n', [copy]: 'theirs\n', '/t/Own.md': 'own\n' })
  holdSpaces({ id: 'S', name: 's', root: '/s' }, { id: 'T', name: 't', root: '/t' })
  localStorage.setItem('orden:words-carried', JSON.stringify([theirs]))
  await renamed(theirs, copy)
  const { carried } = needPort('sync.workspace')
  expect([copy, '/t/Own.md'].map((path) => [reachedAs(path), carried(path)])).toEqual([
    ['note', true],
    [null, false],
  ])
})
test('a PDF another program changed is drawn again by its notebooks, and its highlights by its pages', async () => {
  const [paper, beside] = ['/s/Paper.pdf', '/s/Paper.pdf.highlights.json']
  const drawnAs = (file: string) => paperEdition({ file, note: '/s/Paper.pages', root: '/s', card: false })
  const [marks, edition] = [marksFromOutside(paper), drawnAs('Paper.pdf')]
  await modified(beside)
  await created(beside)
  await removed(beside)
  await modified('/s/Other.pdf')
  await vi.waitFor(() => expect(drawnAs('Other.pdf')).toBe(1))
  expect([marksFromOutside(paper), drawnAs('Paper.pdf')]).toEqual([marks + 3, edition])
  await modified(paper)
  await vi.waitFor(() => expect(drawnAs('Paper.pdf')).toBe(edition + 1))
  await removed(paper)
  await created(paper)
  await vi.waitFor(() => expect([marksFromOutside(paper), drawnAs('Paper.pdf')]).toEqual([marks + 3, edition + 2]))
})
