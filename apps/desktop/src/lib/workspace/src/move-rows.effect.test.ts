import { flushSync } from 'svelte'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { disk, machine } from '../../../../test/machine'
import { memoryStorage } from '../../../../test/disk'
import { settle } from '../../../../test/effects/settle'

const held = { refuse: false, reading: Promise.resolve() }
vi.mock('../../platform/src/tauri', (original) =>
  machine(original, {
    invoke: async (command: string, args?: Record<string, unknown>) => {
      if (command === 'rename_note' && held.refuse) throw new Error('the disk said no')
      const answer = await disk.invoke(command, args)
      if (command === 'read_tree') await held.reading
      return answer
    },
  }),
)
vi.stubGlobal('localStorage', memoryStorage())
const { arriving } = await import('../../accounts/src/api')
const { workspace } = await import('./workspace.svelte')
const { flatRows } = await import('../../tree/src/api')
const { seen } = await import('../test/seen.svelte')
const ROOT = '/spaces/Work'
const at = (name: string) => `${ROOT}/${name}`
const rows = () => flatRows(workspace.shownTree, (path) => workspace.isExpanded(path)).map((row) => row.entry.path)
async function watched(names: readonly string[], run: () => Promise<unknown>) {
  const watching = seen(() => {
    const now = rows()
    return names.map((name) => now.indexOf(at(name)))
  })
  try {
    await run()
    flushSync()
  } finally {
    watching.stop()
  }
  return watching.values.map((one) => one.join(' '))
}
const once = (spots: readonly string[]) => [...new Set(spots)]
beforeEach(async () => {
  disk.reset()
  held.refuse = false
  held.reading = Promise.resolve()
  disk.folders.add(ROOT).add(at('Box'))
  for (const name of ['Alpha', 'Bravo', 'Charlie', 'Delta']) disk.files.set(at(`${name}.md`), `# ${name}\n`)
  disk.files.set(at('Box/Inner.md'), '# Inner\n')
  workspace.changeSpaces(() => [{ id: 'work', name: 'Work', root: ROOT }])
  workspace.activeSpaceId = 'work'
  await workspace.loadTree()
  flushSync()
})
describe('a renamed row', () => {
  test('in a hand-made order stays in its place, never passing by the bottom', async () => {
    workspace.arranged.set(ROOT, ['Delta.md', 'Charlie.md', 'Box', 'Bravo.md', 'Alpha.md'])
    flushSync()
    const start = rows().indexOf(at('Charlie.md'))
    const spots = await watched(['Charlie.md', 'Charlie2.md'], () => workspace.rename(at('Charlie.md'), 'Charlie2.md'))
    expect(once(spots)).toEqual([`${String(start)} -1`, `-1 ${String(start)}`])
  })
  test('of an open folder keeps the folder open and its notes listed', async () => {
    workspace.toggleFolder(at('Box'))
    flushSync()
    const spots = await watched(['Box/Inner.md', 'Crate/Inner.md'], () => workspace.rename(at('Box'), 'Crate'))
    expect(spots.every((one) => one.split(' ').some((spot) => spot !== '-1'))).toBe(true)
  })
  test('heard from another device moves once, the tree and its order together', async () => {
    workspace.arranged.set(ROOT, ['Delta.md', 'Charlie.md', 'Box', 'Bravo.md', 'Alpha.md'])
    flushSync()
    const start = rows().indexOf(at('Charlie.md'))
    const spots = await watched(['Charlie.md', 'Charlie2.md'], async () => {
      await disk.invoke('rename_note', { from: at('Charlie.md'), to: at('Charlie2.md') })
      await workspace.fileMoved(at('Charlie.md'), at('Charlie2.md'), 'file')
    })
    expect(once(spots)).toEqual([`${String(start)} -1`, `-1 ${String(start)}`])
  })
  test('whose rename the disk refused goes back, and never shows its new name out of place', async () => {
    workspace.arranged.set(ROOT, ['Delta.md', 'Charlie.md', 'Box', 'Bravo.md', 'Alpha.md'])
    flushSync()
    const start = rows().indexOf(at('Charlie.md'))
    held.refuse = true
    const spots = await watched(['Charlie.md', 'Charlie2.md'], () =>
      workspace.rename(at('Charlie.md'), 'Charlie2.md').catch(() => undefined),
    )
    expect(once(spots).every((one) => one.split(' ').includes(String(start)))).toBe(true)
    expect(rows().indexOf(at('Charlie.md'))).toBe(start)
    expect(workspace.arranged.listOf(ROOT)).toContain('Charlie.md')
  })
})
describe('a row renamed on another device while the space is read stays chosen, and open (lxorb/orden-issues#2601)', () => {
  const arrives = async (from: string, to: string, listed = async () => undefined as unknown) => {
    await disk.invoke('rename_note', { from: at(from), to: at(to) })
    await listed()
    await workspace.fileMoved(at(from), at(to), from.endsWith('.md') ? 'file' : 'folder')
  }
  const kept = (note: string, folder: string) => {
    flushSync()
    expect(workspace.selection).toEqual([at(note), at('Delta.md')])
    expect(workspace.isExpanded(at(folder))).toBe(true)
    expect(rows()).toContain(at(`${folder}/Inner.md`))
  }
  beforeEach(() => {
    workspace.select(at('Charlie.md'))
    workspace.toggleSelect(at('Delta.md'))
    if (!workspace.isExpanded(at('Box'))) workspace.toggleFolder(at('Box'))
    flushSync()
  })
  test('when the new name is read before it is told', async () => {
    await arrives('Charlie.md', 'Charlie2.md', () => workspace.loadTree())
    await arrives('Box', 'Crate', () => workspace.loadTree())
    kept('Charlie2.md', 'Crate')
  })
  test('when the old name was read and comes in after it is told', async () => {
    let go!: () => void
    held.reading = new Promise<void>((done) => (go = done))
    const listing = workspace.loadTree()
    await arrives('Charlie.md', 'Charlie2.md')
    await arrives('Box', 'Crate')
    go()
    await listing
    kept('Charlie2.md', 'Crate')
    expect(rows()).not.toContain(at('Charlie.md'))
  })
  test('when the disk refuses the name it was shown under', async () => {
    const back = workspace.showsMove(at('Charlie.md'), at('Charlie2.md'))
    flushSync()
    expect(workspace.selection).toEqual([at('Charlie2.md'), at('Delta.md')])
    back()
    kept('Charlie.md', 'Box')
  })
  test('when the disk refuses a name another row has, which keeps its row and what is kept of it', () => {
    workspace.archive.change(ROOT, ['Alpha.md'], [])
    workspace.showsMove(at('Charlie.md'), at('Alpha.md'))()
    expect([...workspace.archive.keysOf(ROOT)]).toEqual(['Alpha.md'])
    expect(workspace.entryAt(at('Alpha.md'))).not.toBeNull()
    kept('Charlie.md', 'Box')
    workspace.archive.change(ROOT, [], ['Alpha.md'])
  })
})
test('rows chosen where an undo shows them, before the disk has it, stay chosen, and go back with a refusal', async () => {
  const names = ['Alpha.md', 'Bravo.md']
  const undone = async (refuse: boolean) => {
    await workspace.moveMany(names.map(at), at('Box'), false, true)
    held.refuse = refuse
    const undoing = workspace.undoFileAction()
    workspace.select(at('Alpha.md'))
    workspace.toggleSelect(at('Bravo.md'))
    await undoing
    flushSync()
    return workspace.selection
  }
  expect(await undone(false)).toEqual(names.map(at))
  expect(await undone(true)).toEqual(names.map((name) => at(`Box/${name}`)))
  expect(rows()).not.toContain(at('Alpha.md'))
})
test('a row an undo shows stays there and chosen when the folder it left is renamed elsewhere meanwhile', async () => {
  await workspace.moveMany([at('Alpha.md')], at('Box'), false, true)
  const asked = workspace.takesWritesAt.bind(workspace)
  const spy = vi.spyOn(workspace, 'takesWritesAt').mockImplementation(async (...paths) => {
    await disk.invoke('rename_note', { from: at('Box'), to: at('Crate') })
    await workspace.fileMoved(at('Box'), at('Crate'), 'folder')
    await workspace.undone.moved(at('Box'), at('Crate'))
    return asked(...paths)
  })
  const undoing = workspace.undoFileAction()
  workspace.select(at('Alpha.md'))
  await undoing
  spy.mockRestore()
  flushSync()
  expect(disk.files.has(at('Alpha.md'))).toBe(true)
  expect(rows()).toContain(at('Alpha.md'))
  expect(workspace.selection).toEqual([at('Alpha.md')])
})
test('a row whose words are still on the way can be chosen while it is listed', () => {
  arriving.listing([at('Echo.md')])
  workspace.select(at('Echo.md'))
  expect([workspace.isSelected(at('Echo.md')), workspace.selection]).toEqual([true, [at('Echo.md')]])
  arriving.reset()
  expect([workspace.isSelected(at('Echo.md')), workspace.selection]).toEqual([false, []])
})
test('a listing asked for before a row came and answered late neither takes the row away nor its choice', async () => {
  const slowly = async () => {
    let go!: () => void
    held.reading = new Promise<void>((done) => (go = done))
    const listing = workspace.loadTree()
    await settle()
    held.reading = Promise.resolve()
    return () => (go(), listing)
  }
  const early = await slowly()
  await disk.invoke('write_note', { path: at('Echo.md'), content: '# Echo\n' })
  workspace.showEntry(workspace.freshEntry(at('Echo.md'), false))
  workspace.select(at('Echo.md'))
  await early()
  expect(workspace.selection).toEqual([at('Echo.md')])
  const older = await slowly()
  await disk.invoke('write_note', { path: at('Foxtrot.md'), content: '# Foxtrot\n' })
  await workspace.loadTree()
  await older()
  expect(rows()).toContain(at('Foxtrot.md'))
})
test('a row deleted by another program is not chosen', async () => {
  workspace.select(at('Charlie.md'))
  workspace.toggleSelect(at('Delta.md'))
  disk.files.delete(at('Charlie.md'))
  await workspace.loadTree()
  expect(workspace.selection).toEqual([at('Delta.md')])
})
