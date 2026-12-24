import type { Entry } from '@orden/contracts'
import { describe, expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/disk'
import { stands, withLook } from '../../../../test/look'

const { told, disk, listed, reads, scanned } = vi.hoisted(() => ({
  listed: { all: [] as Entry[] },
  reads: [] as string[],
  told: [] as string[],
  disk: new Map<string, string>(),
  scanned: { notes: [] as string[], files: [] as string[] },
}))
vi.mock('../../platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/tauri')>()),
  invoke: withLook(async (command: string, args: Record<'from' | 'to' | 'path' | 'root' | 'content', string>) => {
    if (command === 'scan_links') {
      const { scanNote } = await import('@orden/scan/note')
      return { notes: scanned.notes.map((one) => scanNote(one, disk.get(`/s/${one}`) ?? '')), files: scanned.files }
    }
    if (command === 'read_tree') return listed.all.find((one) => one.path === args.root) ?? { children: listed.all }
    if (command === 'file_stamp' || command === 'root_there')
      return stands(
        command,
        listed.all.find((one) => one.path === args.path),
      )
    if (command === 'read_note') {
      reads.push(args.path)
      return disk.get(args.path) ?? null
    }
    if (command === 'write_note') {
      disk.set(args.path, args.content)
      return void told.push(`write ${args.path}`)
    }
    told.push(`${command} ${args.from} -> ${args.to}`)
  }),
}))
vi.mock('../../file-writes/src/api', async (original) => ({
  ...(await original<typeof import('../../file-writes/src/api')>()),
  copyPath: async (from: string, to: string) => {
    if (from.includes('Locked')) throw new Error('denied')
    for (const [path, text] of [...disk]) {
      if (path === from || path.startsWith(`${from}/`)) disk.set(to + path.slice(from.length), text)
    }
    told.push(`copy ${from} -> ${to}`)
  },
  writeBytes: async () => undefined,
}))
vi.stubGlobal('localStorage', memoryStorage())
const { serveWorkspace } = await import('./services')
serveWorkspace({
  rowsCopied: () =>
    Promise.resolve({
      idsLeftOut: (into: string) =>
        Promise.resolve(into.startsWith('/s/Bugs/') ? (_, text) => text.replace(/^id: BUG-.*\n/m, '') : null),
    }),
})
const { copyRows } = await import('./copying')
const { links } = await import('../../link-index/src/api')
const { startup } = await import('../../launch/src/api')
void startup.shown()
const { ItemMetaStore } = await import('../../space-kept/src/api')
const { Protection } = await import('../../protect/src/protection.svelte')
const meta = new ItemMetaStore((path) => (path?.startsWith('/t/') ? '/t' : '/s'))
const entry = (path: string, children: Entry[] = []): Entry => ({
  name: path.replace(/^.*\//, ''),
  path,
  is_dir: children.length > 0,
  modified: 0,
  created: 0,
  children,
})
function rig(entries: Entry[]) {
  told.length = 0
  reads.length = 0
  listed.all = entries
  return {
    documentAt: () => null,
    undone: { record: () => undefined },
    itemMeta: meta,
    protection: { copied: () => undefined, moved: () => undefined },
    rootHolding: () => '/s',
    shown: new Set<string>(),
    showEntry(one: Entry) {
      this.shown.add(one.path)
    },
    heardGone(path: string) {
      this.shown.delete(path)
    },
    freshEntry: (path: string) => entry(path),
    freeNameOnDisk: async (_dir: string, wanted: string) => (wanted === 'Trip' ? 'Trip x' : wanted),
    fileMoved: async (from: string, to: string) => void told.push(`moved ${from} -> ${to}`),
    fileCame: async (path: string) => void told.push(`came ${path}`),
    pageNoteForPdf: async () => null,
    savingSettled: async () => undefined,
  }
}
describe('a copied folder note', () => {
  test('is renamed before the copy is told, and is never told as a move', async () => {
    disk.clear()
    disk.set('/s/Trip/Trip.md', '# Trip\n')
    const ws = rig([entry('/s/Trip', [entry('/s/Trip/Trip.md')])])
    await copyRows(ws as never, ['/s/Trip'], () => '/s')
    expect(reads).toEqual([])
    expect(told).toEqual([
      'copy /s/Trip -> /s/Trip copy',
      'rename_note /s/Trip copy/Trip.md -> /s/Trip copy/Trip copy.md',
      'came /s/Trip copy',
    ])
  })
})
describe('a copied note in a base that numbers its rows', () => {
  test('comes without the id, so the original keeps it', async () => {
    disk.clear()
    disk.set('/s/Bugs/A.md', '---\nid: BUG-2\nstatus: Doing\n---\nText\n')
    const ws = rig([entry('/s/Bugs/A.md')])
    const { hearWrites } = await import('../../file-writes/src/api')
    const heard: string[] = []
    const deaf = hearWrites({
      there: () => Promise.resolve(true),
      made: () => Promise.resolve(),
      wrote: () => undefined,
      changed: (path) => Promise.resolve(void heard.push(path)),
    })
    await copyRows(ws as never, ['/s/Bugs/A.md'], () => '/s/Bugs/2025')
    deaf()
    expect(heard).toEqual(['/s/Bugs/2025/A.md'])
    expect(told).toEqual([
      'copy /s/Bugs/A.md -> /s/Bugs/2025/A.md',
      'write /s/Bugs/2025/A.md',
      'came /s/Bugs/2025/A.md',
    ])
    expect(disk.get('/s/Bugs/2025/A.md')).toBe('---\nstatus: Doing\n---\nText\n')
    expect(disk.get('/s/Bugs/A.md')).toContain('id: BUG-2')
  })
  test('and every note of a copied folder does too', async () => {
    disk.clear()
    disk.set('/s/Bugs/Sprint/X.md', '---\nid: BUG-3\n---\n')
    disk.set('/s/Bugs/Sprint/Deep/Y.md', '---\nid: BUG-4\n---\n')
    const ws = rig([
      entry('/s/Bugs/Sprint', [
        entry('/s/Bugs/Sprint/X.md'),
        entry('/s/Bugs/Sprint/Deep', [entry('/s/Bugs/Sprint/Deep/Y.md')]),
      ]),
    ])
    await copyRows(ws as never, ['/s/Bugs/Sprint'], () => '/s/Bugs/2025')
    expect(disk.get('/s/Bugs/2025/Sprint/X.md')).not.toContain('BUG')
    expect(disk.get('/s/Bugs/2025/Sprint/Deep/Y.md')).not.toContain('BUG')
    expect(told.at(-1)).toBe('came /s/Bugs/2025/Sprint')
  })
})
describe('a copy keeps what Orden keeps about the item', () => {
  test('a copied note keeps its metadata, icon and all', async () => {
    disk.clear()
    disk.set('/s/Groceries.md', '- [x] Milk\n')
    meta.set('/s/Groceries.md', { 'todo-list': 'yes', icon: 'cart', 'done-on': 'abc:20261101' })
    const ws = rig([entry('/s/Groceries.md')])
    await copyRows(ws as never, ['/s/Groceries.md'], () => '/s/Old')
    expect(meta.of('/s/Old/Groceries.md')).toEqual({
      'todo-list': 'yes',
      icon: 'cart',
      'done-on': 'abc:20261101',
    })
    expect(meta.of('/s/Groceries.md')).toEqual({
      'todo-list': 'yes',
      icon: 'cart',
      'done-on': 'abc:20261101',
    })
  })
  test('every note of a copied folder keeps its own, the renamed folder note too', async () => {
    disk.clear()
    disk.set('/s/Trip/Trip.md', '# Trip\n')
    disk.set('/s/Trip/Packing.md', '- [ ] Socks\n')
    meta.set('/s/Trip', { icon: 'plane' })
    meta.set('/s/Trip/Trip.md', { cover: 'sea' })
    meta.set('/s/Trip/Packing.md', { 'todo-list': 'yes' })
    const ws = rig([entry('/s/Trip', [entry('/s/Trip/Trip.md'), entry('/s/Trip/Packing.md')])])
    await copyRows(ws as never, ['/s/Trip'], () => '/s')
    expect(meta.of('/s/Trip copy')).toEqual({ icon: 'plane' })
    expect(meta.of('/s/Trip copy/Trip copy.md')).toEqual({ cover: 'sea' })
    expect(meta.of('/s/Trip copy/Trip.md')).toBeNull()
    expect(meta.of('/s/Trip copy/Packing.md')).toEqual({ 'todo-list': 'yes' })
    expect(meta.of('/s/Trip/Trip.md')).toEqual({ cover: 'sea' })
  })
  test('a note copied into another space takes it there', async () => {
    disk.clear()
    disk.set('/s/Plan.md', '- [ ] Call\n')
    meta.set('/s/Plan.md', { 'todo-list': 'yes' })
    const ws = rig([entry('/s/Plan.md')])
    await copyRows(ws as never, ['/s/Plan.md'], () => '/t')
    expect(meta.of('/t/Plan.md', '/t')).toEqual({ 'todo-list': 'yes' })
  })
  test('a protected note copied leaves a copy that is as protected', async () => {
    disk.clear()
    disk.set('/s/Diary.md', 'what nobody may read\n')
    const ws = rig([entry('/s/Diary.md')])
    const protection = new Protection()
    protection.set('/s', '/s/Diary.md', 'password')
    await copyRows(
      {
        ...ws,
        protection,
        rootHolding: (path: string | null) => (path?.startsWith('/t/') ? '/t' : '/s'),
      } as never,
      ['/s/Diary.md'],
      () => '/t',
    )
    expect(protection.covering('/t/Diary.md')).toEqual([{ root: '/t', key: 'Diary.md', way: 'password' }])
  })
  test('a folder whose folder note is protected leaves a copy whose renamed folder note is as protected', async () => {
    disk.clear()
    disk.set('/s/Trip/Trip.md', '# Trip\n')
    const ws = rig([entry('/s/Trip', [entry('/s/Trip/Trip.md')])])
    const protection = new Protection()
    protection.set('/s', '/s/Trip/Trip.md', 'password')
    await copyRows({ ...ws, protection } as never, ['/s/Trip'], () => '/s')
    expect(protection.locked('/s/Trip copy/Trip copy.md')).toBe(true)
    expect(protection.agentsMay('/s/Trip copy/Trip copy.md')).toBe(false)
  })
})
describe('a copy that fails', () => {
  test('takes its placeholder row out of the tree again', async () => {
    disk.clear()
    disk.set('/s/Locked.md', '# Locked\n')
    const ws = rig([entry('/s/Locked.md')])
    const made = await copyRows(ws as never, ['/s/Locked.md'], () => '/s/Box')
    expect(made).toEqual({ landed: [], left: ['/s/Locked.md'] })
    expect([...ws.shown]).toEqual([])
  })
})
describe('a note copied into another folder', () => {
  async function space(notes: Record<string, string>, files: string[]) {
    disk.clear()
    for (const [path, text] of Object.entries(notes)) disk.set(`/s/${path}`, text)
    scanned.notes = Object.keys(notes)
    scanned.files = files
    await links.build('/s')
  }
  test('resolves every link and picture its source resolved', async () => {
    const plan = '![](../assets/a.png) [readme](../Read%20me.md) [[Read me]]\n'
    await space({ 'Work/Plan.md': plan, 'Read me.md': '# Read me\n' }, ['assets/a.png'])
    await copyRows(rig([entry('/s/Work/Plan.md')]) as never, ['/s/Work/Plan.md'], () => '/s')
    expect(disk.get('/s/Plan.md')).toBe('![](assets/a.png) [readme](Read%20me.md) [[Read me]]\n')
    expect(disk.get('/s/Work/Plan.md')).toBe(plan)
  })
  test('of a copied folder, keeps the links within the folder and puts right the ones out of it', async () => {
    const day = '![](../../assets/a.png) [gear](Gear/List.md) ![](map.png)\n'
    await space({ 'Work/Tour/Day.md': day, 'Work/Tour/Gear/List.md': '# List\n' }, [
      'assets/a.png',
      'Work/Tour/map.png',
    ])
    const ws = rig([
      entry('/s/Work/Tour', [
        entry('/s/Work/Tour/Day.md'),
        entry('/s/Work/Tour/map.png'),
        entry('/s/Work/Tour/Gear', [entry('/s/Work/Tour/Gear/List.md')]),
      ]),
    ])
    await copyRows(ws as never, ['/s/Work/Tour'], () => '/s')
    expect(disk.get('/s/Tour/Day.md')).toBe('![](../assets/a.png) [gear](Gear/List.md) ![](map.png)\n')
    expect(disk.get('/s/Work/Tour/Day.md')).toBe(day)
  })
})
