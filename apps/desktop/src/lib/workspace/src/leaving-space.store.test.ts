import { beforeEach, expect, test, vi } from 'vitest'
import { fakeLocks } from '../../../../test/fake-locks'
import { disk, machine } from '../../../../test/machine'

const landing = { now: (): unknown => undefined }
const power = { fails: null as string | null, cut: null as string | null, held: 0, rehomed: [] as unknown[] }
beforeEach(() => Object.assign(power, { fails: null, cut: null, held: 0, rehomed: [] }))
vi.mock('../../platform/src/tauri', () =>
  machine({
    invoke: (command: string, args?: Record<string, unknown>) => {
      if (command === 'copy_path') {
        landing.now()
        if (String(args?.from) === power.fails) return Promise.reject(new Error('no space left on device'))
      }
      if (command === 'rehome_snapshots') {
        const moves = args?.moves as { from: string; to: string }[]
        const at = power.fails === command ? 0 : moves.findIndex(({ from }) => from === power.fails)
        power.rehomed.push(...moves.slice(0, at < 0 ? undefined : at))
        return at === 0 ? Promise.reject(new Error('denied')) : Promise.resolve(at < 0 ? moves.length : at)
      }
      if (command === 'rename_note' && args?.from === power.fails) return Promise.reject(new Error('is held'))
      if (String(args?.path).startsWith('/former')) return Promise.reject(new Error('is outside the notes folder'))
      if (command === power.cut) {
        power.held++
        return new Promise(() => undefined)
      }
      if (command === 'write_note' && args?.path === power.fails) return Promise.reject(new Error('is held'))
      if (command === power.fails) return Promise.reject(new Error('no space left on device'))
      return disk.invoke(command, args)
    },
  }),
)
const PLAN = '![](../assets/a.png)\n'
async function start() {
  vi.resetModules()
  vi.stubGlobal('navigator', { userAgent: '', locks: fakeLocks() })
  const { workspace } = await import('./workspace.svelte')
  const { startup } = await import('../../launch/src/api')
  void startup.shown()
  workspace.changeSpaces(() => [
    { id: 'S', name: 's', root: '/s' },
    { id: 'T', name: 't', root: '/t' },
  ])
  workspace.activeSpaceId = 'S'
  await workspace.loadTree()
  return workspace
}
async function linksRead(note: string, target: string) {
  const { links } = await import('../../link-index/src/api')
  await vi.waitFor(() => expect(links.reachedOf(note, { kind: 'markdown', target } as never)).not.toBeNull())
}
test('a note moved to another space takes the pictures it shows along, and one undo puts its words back', async () => {
  disk.folders.add('/s').add('/s/Work').add('/s/assets').add('/t')
  disk.files.set('/s/Work/Plan.md', PLAN)
  disk.files.set('/s/assets/a.png', 'PNG')
  const workspace = await start()
  await linksRead('/s/Work/Plan.md', '../assets/a.png')
  await workspace.move('/s/Work/Plan.md', '/t')
  expect(disk.files.get('/t/assets/a.png')).toBe('PNG')
  expect(disk.files.get('/s/assets/a.png')).toBe('PNG')
  expect(disk.files.get('/t/Plan.md')).toBe('![](assets/a.png)\n')
  await workspace.undoFileAction()
  expect(disk.files.get('/s/Work/Plan.md')).toBe(PLAN)
  expect(disk.files.has('/t/Plan.md')).toBe(false)
  disk.files.delete('/t/assets/a.png')
  landing.now = () => disk.files.set('/t/assets/a.png', 'THEIRS')
  await workspace.move('/s/Work/Plan.md', '/t')
  expect(disk.files.get('/t/assets/a.png')).toBe('THEIRS')
  expect(disk.files.get('/s/assets/a.png')).toBe('PNG')
  expect(disk.files.get('/t/Plan.md')).toBe('![](assets/a.png)\n')
})
test('a note leaves its space with the words typed while its picture came along in its file, and so it comes back when that is undone (lxorb/orden-issues#3342)', async () => {
  disk.folders.add('/s').add('/s/Work').add('/s/assets').add('/t')
  disk.files.set('/s/Work/Four.md', '![](../assets/d.png)').set('/s/assets/d.png', 'PNG')
  const workspace = await start()
  await linksRead('/s/Work/Four.md', '../assets/d.png')
  await (await (await import('./api')).acrossStarting()).startAcross()
  const left: string[] = []
  workspace.fileOps.doneBy(async (op, run) => {
    if (op.op === 'moved') left.push(disk.files.get(op.from) ?? '')
    await run()
  })
  await workspace.openEntry('/s/Work/Four.md', { activate: true })
  const types = (more: string) => {
    const note = workspace.tabs.find((one) => one.path?.endsWith('Four.md'))?.note
    if (!note) throw new Error('the note is not open')
    const end = note.text.length
    note.edited([{ from: end, to: end, insert: more }], note.text + more)
    workspace.owedWords(note)
  }
  landing.now = () => {
    landing.now = () => undefined
    types(' mk41z')
  }
  await workspace.move('/s/Work/Four.md', '/t')
  types(' mk42z')
  await workspace.undoFileAction()
  expect(left).toEqual(['![](../assets/d.png) mk41z', '![](assets/d.png) mk41z mk42z'])
  expect(disk.files.get('/s/Work/Four.md')).toBe('![](../assets/d.png) mk41z mk42z')
})
test('words typed while a note leaves its space are in its file there (lxorb/orden-issues#2499)', async () => {
  disk.folders.add('/s').add('/s/Work').add('/t')
  disk.files.set('/s/Work/Five.md', 'Five.')
  const workspace = await start()
  await (await (await import('./api')).acrossStarting()).startAcross()
  await workspace.openEntry('/s/Work/Five.md', { activate: true })
  workspace.fileOps.doneBy(async (_op, run) => {
    const note = workspace.tabs.find((one) => one.path?.endsWith('Five.md'))?.note
    note?.edited([{ from: 0, to: note.text.length, insert: 'Five. mk51z' }], 'Five. mk51z')
    if (note) workspace.owedWords(note)
    await run()
  })
  await workspace.move('/s/Work/Five.md', '/t')
  await vi.waitFor(() => expect(disk.files.get('/t/Five.md')).toBe('Five. mk51z'))
  expect(disk.files.has('/s/Work/Five.md')).toBe(false)
})
test('a note whose picture cannot come along stays where it is, and nothing of it is left in the other space', async () => {
  disk.folders.add('/s').add('/s/Work').add('/s/assets').add('/t')
  disk.files.set('/s/Work/Two.md', '![](../assets/b.png) ![](../assets/c.png)\n')
  disk.files.set('/s/assets/b.png', 'PNG').set('/s/assets/c.png', 'PNG')
  const workspace = await start()
  await linksRead('/s/Work/Two.md', '../assets/c.png')
  power.fails = '/s/assets/c.png'
  await expect(workspace.move('/s/Work/Two.md', '/t')).rejects.toThrow('no space left')
  power.fails = null
  expect(disk.files.get('/s/Work/Two.md')).toBe('![](../assets/b.png) ![](../assets/c.png)\n')
  expect([...disk.files.keys()].filter((path) => path.startsWith('/t/') && /[bc]\.png|Two/.test(path))).toEqual([])
})
test('of two notes that show one picture the one that goes has it, whichever of them stays (lxorb/orden-issues#3337)', async () => {
  for (const [stays, goes] of [
    ['Eins', 'Zwei'],
    ['Zwei', 'Eins'],
  ] as const) {
    disk.reset()
    disk.folders.add('/s').add('/s/Work').add('/s/assets').add('/t')
    for (const name of [stays, goes]) disk.files.set(`/s/Work/${name}.md`, '![](../assets/e.png)\n')
    disk.files.set('/s/assets/e.png', 'PNG')
    const workspace = await start()
    for (const name of [stays, goes]) await linksRead(`/s/Work/${name}.md`, '../assets/e.png')
    power.fails = `/s/Work/${stays}.md`
    const both = ['/s/Work/Eins.md', '/s/Work/Zwei.md']
    expect(await workspace.moveMany(both, '/t', false, true)).toBe(false)
    expect(disk.files.get(`/t/${goes}.md`)).toBe('![](assets/e.png)\n')
    expect(disk.files.get(`/s/Work/${stays}.md`)).toBe('![](../assets/e.png)\n')
    expect([disk.files.get('/t/assets/e.png'), workspace.undone.stack.length]).toEqual(['PNG', 1])
  }
})
test('a move the power went out on, or whose versions were refused, is finished by the next start', async () => {
  disk.folders.add('/s').add('/s/Work').add('/s/assets').add('/t')
  disk.files.set('/s/Work/Three.md', '![](../assets/b.png)\n').set('/s/assets/b.png', 'PNG')
  const before = await start()
  await linksRead('/s/Work/Three.md', '../assets/b.png')
  power.cut = 'rename_note'
  disk.files.set('/t/Three.md', '![](../assets/b.png)\n')
  void before.move('/s/Work/Three.md', '/t')
  await vi.waitFor(() => expect(power.held).toBe(1))
  expect(localStorage.getItem('orden:moving')).toContain('Three')
  disk.files.delete('/s/Work/Three.md')
  power.cut = null
  power.fails = 'rehome_snapshots'
  await (await start()).finishHalves()
  expect(disk.files.get('/t/Three.md')).toBe('![](assets/b.png)\n')
  power.fails = null
  await (await start()).finishHalves()
  expect(power.rehomed).toEqual([{ from: '/s/Work/Three.md', to: '/t/Three.md' }])
  await (await start()).finishHalves()
  expect(power.rehomed).toHaveLength(1)
})
test('of a hundred notes the power went out on, the next start finishes each that went and forgets the one that stayed (lxorb/orden-issues#3337)', async () => {
  disk.folders.add('/s').add('/s/Work').add('/s/Into')
  const went = Array.from({ length: 100 }, (_, at) => `/s/Work/n${at}.md`)
  const all = [...went, '/s/Work/stays.md']
  const into = (path: string) => path.replace('Work', 'Into')
  const linked = (paths: readonly string[]) => paths.map((path) => `[a](${path.slice('/s/'.length)})`).join('\n')
  for (const path of all) disk.files.set(path, path)
  disk.files.set('/s/Lists.md', linked(all))
  const before = await start()
  await linksRead('/s/Lists.md', 'Work/n0.md')
  power.cut = 'rename_note'
  void before.moveMany(all, '/s/Into', false, true)
  await vi.waitFor(() => expect(power.held).toBe(32))
  expect(JSON.parse(localStorage.getItem('orden:moving') ?? '')).toEqual(
    all.map((from) => ({ from, to: into(from), kind: 'file', words: [] })),
  )
  for (const path of went) {
    disk.files.delete(path)
    disk.files.set(into(path), path)
  }
  power.cut = null
  const after = await start()
  await linksRead('/s/Lists.md', 'Work/stays.md')
  await after.finishHalves()
  expect(disk.files.get('/s/Lists.md')).toBe(linked([...went.map(into), '/s/Work/stays.md']))
  expect(power.rehomed).toEqual(went.map((from) => ({ from, to: into(from) })))
  expect(localStorage.getItem('orden:moving')).toBeNull()
})
test('no move is forgotten before its versions are home, and of those that only wait for a link the oldest are (lxorb/orden-issues#3337)', async () => {
  disk.folders.add('/s')
  const waits = Array.from({ length: 70 }, (_, at) => {
    return { from: `/s/w${at}.md`, to: `/s/W${at} there.md`, kind: 'file', home: true, owed: ['/s/Lists.md'] }
  })
  localStorage.setItem('orden:moving', JSON.stringify(waits))
  const workspace = await start()
  power.fails = 'rehome_snapshots'
  const moves = Array.from({ length: 100 }, (_, at) => ({ from: `/s/n${at}.md`, to: `/s/m${at}.md` }))
  for (const { from, to } of moves) await workspace.fileMoved(from, to, 'file')
  power.fails = null
  await workspace.fileMoved(A, B, 'file')
  expect(power.rehomed).toEqual([...moves, { from: A, to: B }])
  const left = JSON.parse(localStorage.getItem('orden:moving') ?? '') as { from: string }[]
  expect(left.map(({ from }) => from)).toEqual(waits.slice(-64).map(({ from }) => from))
})
const A = '/s/a.md'
const B = '/s/b.md'
const C = '/s/c.md'
test('versions refused over two moves in a row go to where the note is in the end', async () => {
  disk.folders.add('/s')
  disk.files.set(C, 'words')
  const workspace = await start()
  power.fails = 'rehome_snapshots'
  await workspace.fileMoved(A, B, 'file')
  await workspace.fileMoved(B, C, 'file')
  await workspace.finishHalves()
  power.fails = null
  await workspace.finishHalves()
  expect(power.rehomed).toEqual([
    { from: A, to: B },
    { from: B, to: C },
  ])
})
test('versions refused before a move was taken back are moved there and back', async () => {
  disk.folders.add('/s')
  disk.files.set(A, 'words')
  const workspace = await start()
  power.fails = 'rehome_snapshots'
  await workspace.fileMoved(A, B, 'file')
  power.fails = null
  await workspace.fileMoved(B, A, 'file')
  await workspace.finishHalves()
  expect(power.rehomed).toEqual([
    { from: A, to: B },
    { from: B, to: A },
  ])
})
test('a window that opens while another renames waits before it judges that move', async () => {
  disk.folders.add('/s')
  disk.files.set(A, 'words')
  const workspace = await start()
  const held: (() => void)[] = []
  workspace.fileOps.doneBy(async (_op, run) => {
    await new Promise<void>((done) => held.push(done))
    await run()
  })
  const moving = workspace.renameOnDisk(A, B, 'file')
  await vi.waitFor(() => expect(held).toHaveLength(1))
  expect(localStorage.getItem('orden:moving')).toContain(A)
  const opened = workspace.finishHalves()
  await workspace.loadTree()
  held[0]?.()
  await Promise.all([moving, opened])
  expect(power.rehomed).toEqual([{ from: A, to: B }])
})
test('a rename by another program takes the versions along', async () => {
  disk.folders.add('/s')
  disk.files.set(B, 'words')
  await start()
  const { outsideHearing } = await import('./api')
  await (await outsideHearing()).heardChange({ kind: 'renamed', from: A, path: B, dir: false } as never)
  expect(power.rehomed).toEqual([{ from: A, to: B }])
})
test('a rename begins only once the move it owes is on the disk', async () => {
  disk.folders.add('/s')
  disk.files.set(A, 'words')
  disk.files.delete(B)
  const workspace = await start()
  const table = vi.spyOn(indexedDB, 'open').mockImplementation(() => {
    throw new Error('no table')
  })
  await expect(workspace.renameOnDisk(A, B, 'file')).rejects.toThrow('no table')
  table.mockRestore()
  expect([disk.files.has(A), disk.files.has(B)]).toEqual([true, false])
  await workspace.finishHalves()
  expect(power.rehomed).toEqual([])
})
test('the move of a spaces folder is finished by the next start, though the former folder cannot be asked', async () => {
  localStorage.setItem('orden:moving', JSON.stringify([{ from: '/former', to: '/s', kind: 'space' }]))
  await (await start()).finishHalves()
  expect(power.rehomed).toEqual([{ from: '/former', to: '/s' }])
  expect(localStorage.getItem('orden:moving')).toBeNull()
})
test('a move cut short is finished to where a later move has taken the note since', async () => {
  disk.folders.add('/s')
  disk.files.set(C, 'words').delete(A)
  disk.files.delete(B)
  const [owed, later] = [
    { from: A, to: B, kind: 'file' },
    { from: B, to: C, kind: 'file', ended: true },
  ]
  localStorage.setItem('orden:moving', JSON.stringify([owed, later]))
  const workspace = await start()
  const told = vi.spyOn(workspace.fileOps, 'tell')
  await workspace.finishHalves()
  expect(told.mock.calls.map(([op]) => op)).toMatchObject([{ op: 'moved', from: A, to: C }])
  expect(power.rehomed).toEqual([
    { from: A, to: B },
    { from: B, to: C },
  ])
})
test('versions follow the moves one by one, and none passes one that was refused', async () => {
  disk.folders.add('/new').add('/s')
  disk.files.set('/new/y.md', 'words')
  localStorage.setItem('orden:moving', JSON.stringify([{ from: '/former', to: '/new', kind: 'space' }]))
  const workspace = await start()
  await workspace.fileMoved('/new/x.md', '/new/y.md', 'file')
  await workspace.finishHalves()
  const inside = { from: '/new/x.md', to: '/new/y.md' }
  expect(power.rehomed).toEqual([{ from: '/former', to: '/new' }, inside])
  power.fails = '/old'
  const all = [
    ['/old', '/new'],
    ['/new/x.md', '/new/y.md'],
    ['/new', '/old'],
    ['/old', '/new'],
    ['/new', '/last'],
  ] as const
  for (const [from, to] of all) await workspace.fileMoved(from, to, from.endsWith('.md') ? 'file' : 'folder')
  expect(power.rehomed).toHaveLength(2)
  power.fails = null
  power.rehomed = []
  await (await start()).finishHalves()
  expect(power.rehomed).toEqual(all.map(([from, to]) => ({ from, to })))
  expect(localStorage.getItem('orden:moving')).toBeNull()
})
test('a note that would not take its new link is asked again at each start until it takes it, wherever the target went since, and forgotten once it is gone', async () => {
  const [held, gone, old, now, last] = ['/s/Held.md', '/s/Gone.md', '/s/Old.md', '/s/New.md', '/s/Last.md'] as const
  disk.folders.add('/s')
  disk.files.set(old, 'words').set(held, '[[Old]]').set('/s/Free.md', '[[Old]]')
  const owing = () => JSON.parse(localStorage.getItem('orden:moving') ?? '[]') as { to: string; owed: string[] }[]
  const workspace = await start()
  await linksRead(held, 'Old.md')
  power.fails = held
  await workspace.rename(old, 'New.md')
  expect([disk.files.get(held), disk.files.get('/s/Free.md')]).toEqual(['[[Old]]', '[[New]]'])
  await (await start()).finishHalves()
  expect(owing()).toMatchObject([{ to: now, owed: [held] }])
  await workspace.rename(now, 'Last.md')
  expect(owing()).toMatchObject([{ to: last, owed: [held] }])
  power.fails = null
  power.rehomed = []
  await (await start()).finishHalves()
  expect(disk.files.get(held)).toBe('[[Last]]')
  expect([owing(), power.rehomed]).toEqual([[], []])
  localStorage.setItem(
    'orden:moving',
    JSON.stringify([{ from: old, to: last, kind: 'file', home: true, owed: [gone] }]),
  )
  await (await start()).finishHalves()
  expect(owing()).toEqual([])
  disk.files.set(held, '[[Old]]')
  const cut = { from: old, to: now, kind: 'file' }
  localStorage.setItem('orden:moving', JSON.stringify([cut, { from: now, to: last, kind: 'file', ended: true }]))
  power.fails = held
  await (await start()).finishHalves()
  expect(owing()).toMatchObject([{ to: last, owed: [held] }])
  power.fails = null
  await (await start()).finishHalves()
  expect([disk.files.get(held), owing()]).toEqual(['[[Last]]', []])
})
