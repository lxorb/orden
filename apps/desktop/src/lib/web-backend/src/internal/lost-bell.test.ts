import { describe, expect, test } from 'vitest'
import type { SpaceChange } from '../../../crate/src/api'
import { idOf } from './difference'
import { InternalFolder, type InternalWorld } from './folder'
import { MemoryBytes, sharedWindows, spotsAt } from './memory'

const opened = (bytes: MemoryBytes, windows: ReturnType<typeof sharedWindows>) =>
  InternalFolder.open('one', bytes, {
    foldsCase: true,
    formerGoes: () => Promise.resolve(true),
    ...windows.world(),
  } as InternalWorld)
class Window {
  readonly shown = new Map<string, string>()
  readonly told: SpaceChange[] = []
  constructor(readonly folder: InternalFolder) {
    folder.heard((changes) => {
      this.told.push(...changes)
      for (const one of changes) this.hear(one)
    })
  }
  private under = (path: string) => [...this.shown].filter(([one]) => one === path || one.startsWith(`${path}/`))
  private hear(one: SpaceChange) {
    const going = one.kind === 'renamed' ? this.under(one.from) : one.kind === 'removed' ? this.under(one.path) : []
    for (const [path] of going) this.shown.delete(path)
    if (one.kind === 'removed') return
    if (one.kind === 'renamed')
      for (const [path, is] of going) this.shown.set(one.path + path.slice(one.from.length), is)
    this.shown.set(one.path, one.dir ? 'folder' : `${one.id} ${one.mtime} ${one.size}`)
  }
  async holds() {
    const all = await this.folder.list()
    return Object.fromEntries(
      all.map(({ path, entry: { key, modified, size } }) => [
        path,
        key ? `${idOf(key)} ${modified} ${size}` : 'folder',
      ]),
    )
  }
}
async function several(count: number) {
  const bytes = new MemoryBytes()
  const windows = sharedWindows(true)
  const all: Window[] = []
  for (let at = 0; at < count; at += 1) all.push(new Window(await opened(bytes, windows)))
  return { windows, all }
}
describe('a window that lost every bell of another', () => {
  test('is told at its next look what became of each file and folder, by the names they have now', async () => {
    const { windows, all } = await several(2)
    const [one, two] = all as [Window, Window]
    await one.folder.write('Work/Plan.md', 'plan')
    await one.folder.write('Work/Deep/Eggs.md', 'eggs')
    await one.folder.mkdir('Empty')
    await one.folder.write('Loose.md', 'loose')
    await one.folder.write('Old.md', 'old')
    await one.folder.write('Draft.md', 'draft')
    await windows.woken()
    two.told.length = 0
    await one.folder.move('Work', 'Play')
    await one.folder.move('Empty', 'Full')
    await one.folder.write('Play/Plan.md', 'the plan')
    await one.folder.move('Loose.md', 'New/Kept.md')
    await one.folder.remove('Old.md')
    await one.folder.move('Draft.md', 'Old.md')
    await windows.lost()
    expect(two.told).toEqual([])
    await windows.woken()
    expect(
      two.told.map((change) => [change.kind, ...(change.kind === 'renamed' ? [change.from] : []), change.path]),
    ).toEqual([
      ['renamed', 'Empty', 'Full'],
      ['created', 'New'],
      ['renamed', 'Loose.md', 'New/Kept.md'],
      ['renamed', 'Work', 'Play'],
      ['removed', 'Old.md'],
      ['renamed', 'Draft.md', 'Old.md'],
      ['modified', 'Play/Plan.md'],
    ])
  })
})
test.each(Array.from({ length: 20 }, (_, at) => at + 1))(
  'walk %i: whatever bells are lost, late or doubled, what a window was told adds up to what the folder holds',
  async (seed) => {
    let state = seed
    const below = (most: number) => (state = (state * 48_271) % 2_147_483_647) % most
    const { windows, all } = await several(3)
    const names = ['A', 'B', 'a', 'A/B', 'B/C', 'A/x.md', 'B/x.md', 'x.md', 'X.md', 'y.md', 'C/y.md', 'A/B/y.png']
    const name = () => names[below(names.length)]!
    const trashed: string[] = []
    for (let step = 0; step < 60; step += 1) {
      const { folder } = all[below(all.length)]!
      const act = [
        () => folder.write(name(), 'x'.repeat(below(9))),
        () => folder.write(name(), 'y'.repeat(below(9))),
        () => folder.move(name(), name()),
        () => folder.move(name(), name()),
        () => folder.copy(name(), name()),
        () => folder.mkdir(name()),
        () => folder.remove(name()),
        async () => {
          const id = `t${step}`
          if (await folder.toTrash(name(), { id, kind: 'note', name: id, trashedAt: 1 })) trashed.push(id)
        },
        async () => {
          const id = trashed.shift()
          if (id) await folder.fromTrash(id, spotsAt(name()))
        },
        () => windows.settled(),
        () => windows.lost(),
      ][below(11)]!
      await act().catch(() => undefined)
    }
    await windows.woken()
    const [first] = all
    for (const one of all) {
      const holds = await one.holds()
      expect(Object.fromEntries(one.shown)).toEqual(holds)
      expect(holds).toEqual(await first?.holds())
    }
  },
)
