import { describe, expect, test, vi } from 'vitest'
import type { Row } from '@orden/bases'
import { HERE } from '@orden/contracts'
import { frontMatter } from '@orden/markdown/front-matter'
import { scanNote, type ScannedNote } from '@orden/scan/note'
import { type RowsChange, RowsStore } from './store'

const io = vi.hoisted(() => ({
  disk: new Map<string, string>(),
  out: new Set<string>(),
  held: null as (() => void)[] | null,
  later: false,
}))
const late = async <T>(look: () => T): Promise<T> => {
  const said = io.later ? null : { now: look() }
  await new Promise<void>((go) => (io.held ? io.held.push(go) : go()))
  return said ? said.now : look()
}
const under = (root: string, all: Iterable<string>) =>
  [...all].flatMap((path) => (path.startsWith(`${root}/`) ? [path.slice(root.length + 1)] : []))
const listed = (root: string) => {
  const out = under(root, io.out)
  return under(root, io.disk.keys()).filter((path) => !out.includes(path))
}
vi.mock('../../platform/src/api', () => ({
  isNative: true,
  isVault: () => Promise.resolve(false),
  keptShaped: () => false,
  onDisk: (path: string) => late(() => (io.disk.has(path) ? 'there' : 'gone')),
  isOwnFile: (path: string) => late(() => !io.out.has(path)),
  readText: (path: string) => late(() => io.disk.get(path) ?? null),
  look: (path: string) =>
    late(() => (io.disk.has(path) ? { kind: 'text', text: io.disk.get(path) } : { kind: 'gone' })),
  invoke: async (command: string, { root }: { root: string }) => {
    if (command !== 'scan_links') return null
    const { indexed } = await import('@orden/scan/indexed')
    return late(() => {
      const all = listed(root)
      const words = (path: string) => io.disk.get(`${root}/${path}`) ?? ''
      return {
        notes: all.flatMap((path) => indexed(path, words(path), { size: 1, mtime: 1, ctime: 1 }) ?? []),
        files: all.filter((path) => !path.endsWith('.md')),
        away: under(root, io.out),
      }
    })
  },
}))
vi.mock('../../crate/src/api', () => ({
  scanSpace: (root: string) =>
    late(() =>
      listed(root).map((rest) => {
        const path = `${root}/${rest}`
        return { path, dir: false, size: 1, mtime: 1, mark: io.disk.get(path) }
      }),
    ),
}))
const { links, spaceLinks } = await import('../../link-index/src/api')
const { startup } = await import('../../launch/src/api')
void startup.shown()
let store = new RowsStore({ read: () => Promise.resolve(), notes: () => null, breathe: () => Promise.resolve() })
let roots: string[] = []
links.hearShown((root) => store.shown(root))
links.hearOwn((root, note, was, cause) => store.changedHere(root, note, was, cause))
links.hearMoves((from, to, own, folder) => store.moving(from, to, own, folder))
links.spaceOf = (path) => roots.find((root) => path === root || path.startsWith(`${root}/`)) ?? null
const placed = () => store.spacesAre(roots.map((root) => ({ root, name: root.slice(1) })))
const PLACES = ['', 'Sub/', 'Sub/In/']
const NAMES = ['A.md', 'B.md', 'P.canvas', 'pic.png']
const wordsOf = (path: string, tag: string) =>
  path.endsWith('.md')
    ? `---\nstatus: ${tag}\n---\n#${tag}`
    : JSON.stringify({ nodes: [], edges: [], orden: { version: 1, icon: tag } })
function dice(seed: number) {
  let state = seed + 77
  for (let i = 0; i < 4; i++) state = (state * 48271) % 2147483647
  return (most: number): number => {
    state = (state * 48271) % 2147483647
    return state % most
  }
}
function goes(from: string, to: string): boolean {
  const moved = (held: string) => (held === from || held.startsWith(`${from}/`) ? to + held.slice(from.length) : null)
  const all = [...io.disk.keys(), ...io.out]
  const taken = all.some((held) => held === to || held.startsWith(`${to}/`))
  if (taken || `${to}/`.startsWith(`${from}/`) || !all.some((held) => io.disk.has(held) && moved(held))) return false
  for (const held of [...io.out]) if (moved(held)) io.out.add(moved(held)!).delete(held)
  for (const [held, said] of [...io.disk]) if (moved(held)) io.disk.set(moved(held)!, said).delete(held)
  return true
}
function step(roll: (most: number) => number, tag: string): unknown {
  const one = (all: readonly string[]) => all[roll(all.length)]!
  const path = `${one(roots)}/${one(PLACES)}${one(NAMES)}`
  const kind = roll(9)
  if (kind === 0) {
    const to = one(roots)
    return to === links.rootOf() ? undefined : links.build(to)
  }
  if (kind === 1) return Promise.all(roots.map((root) => links.catchUp(root)))
  if (kind === 2) {
    io.disk.delete(path)
    return roll(2)
      ? links.follow({ op: 'removed', kind: 'file', path, root: links.spaceOf(path)! })
      : links.catchUp(links.spaceOf(path)!)
  }
  if (kind === 3) {
    io.disk.set(path, wordsOf(path, 'elsewhere'))
    io.out.add(path)
    return roll(2) ? links.cameBack(path, false) : links.catchUp(links.spaceOf(path)!)
  }
  if (kind < 6) {
    io.disk.set(path, wordsOf(path, tag))
    if (io.out.delete(path)) return roll(2) ? links.cameBack(path, false) : links.catchUp(links.spaceOf(path)!)
    if (roll(2)) return links.cameBack(path, false)
    links.noteSaved(path, io.disk.get(path)!)
    return undefined
  }
  if (kind === 6 && roll(3) === 0) {
    const from = one(roots)
    const to = `${from}n`
    if (!goes(from, to)) return undefined
    const open = links.rootOf() === from
    roots = roots.map((root) => (root === from ? to : root))
    void links.follow({ op: 'moved', kind: 'space', from, to, root: null })
    placed()
    return open ? links.build(to) : undefined
  }
  const folder = roll(3) === 0
  const from = folder ? `${one(roots)}/${one(['Sub', 'Sub/In', 'Sup'])}` : path
  const to = `${one(roots)}/${folder ? one(['Sub', 'Sup', 'New']) : `${one(PLACES)}${roll(9)}${path.replace(/.*\//, '')}`}`
  if (!goes(from, to)) return undefined
  return links.follow({ op: 'moved', kind: folder ? 'folder' : 'file', from, to, root: links.spaceOf(from)! })
}
const heldBy = (index: ReturnType<typeof spaceLinks>) => ({
  notes: index
    .held()
    .map((note) => `${note.path} ${note.icon ?? note.tags.join()}`)
    .sort(),
  files: [...index.index(HERE).files].sort(),
})
const WORK = '/spaces/Work'
const HOME = '/spaces/Home'
const note = (path: string, status: string): ScannedNote => {
  const text = `---\nstatus: ${status}\n---\n`
  return { ...scanNote(path, text), front: frontMatter(text), stamp: { size: text.length, mtime: 1, ctime: 1 } }
}
function rig(spaces: Record<string, ScannedNote[]>, refused: readonly string[] = []) {
  const read = new Set<string>()
  const meta: Record<string, Record<string, string>> = {}
  const store = new RowsStore({
    read: (root) => (refused.includes(root) ? Promise.reject(new Error('gone')) : Promise.resolve(read.add(root))),
    notes: (root) => (read.has(root) ? (spaces[root] ?? []) : null),
    breathe: () => Promise.resolve(),
    meta: (_, path) => meta[path] ?? null,
  })
  const heard: RowsChange[] = []
  store.watch((change) => heard.push(change))
  const shows = (root: string, notes: ScannedNote[]) => {
    spaces[root] = notes
    store.shown(root)
  }
  return { store, heard, meta, shows }
}
async function opened(spaces: Record<string, ScannedNote[]>) {
  const made = rig(spaces)
  made.store.spacesAre(Object.keys(spaces).map((root) => ({ root, name: root.slice(8) })))
  await made.store.whenRead()
  made.heard.length = 0
  return made
}
const said = (rows: readonly Row[]) => rows.map((row) => `${row.file.space}:${row.path}:${row.note.status as string}`)
describe('the rows of every space', () => {
  test('are ready once every space was asked, one that would not be read too', async () => {
    const { store, heard, shows } = rig({ [WORK]: [note('A.md', 'open')] }, [HOME])
    store.spacesAre([WORK, HOME].map((root) => ({ root, name: 'Same' })))
    shows(WORK, [note('A.md', 'done')])
    expect([store.ready, store.of(WORK), heard]).toEqual([false, [], []])
    await store.whenRead()
    expect([store.ready, said(store.of(WORK))]).toEqual([true, ['Same:A.md:done']])
    expect(heard.map((one) => [one.path, one.added.length])).toEqual([
      [null, 1],
      [null, 0],
    ])
  })
  test('miss no note that is shown the moment they were first read', async () => {
    const notes = [note('0.md', 'open')]
    const store: RowsStore = new RowsStore({
      read: () => Promise.resolve(),
      notes: () => {
        queueMicrotask(() => {
          if (notes.length === 9) return
          notes.push(note(`${notes.length}.md`, 'open'))
          store.shown(WORK)
        })
        return [...notes]
      },
      breathe: () => Promise.resolve(),
    })
    store.spacesAre([{ root: WORK, name: 'Work' }])
    await vi.waitFor(() => expect(store.of(WORK)).toHaveLength(9))
  })
  test('are those of the notes their index shows, told note by note, and made again for none other', async () => {
    const [kept, was] = [note('Kept.md', 'open'), note('Plan.md', 'open')]
    const { store, heard, shows } = await opened({ [WORK]: [kept, was, note('Gone.md', 'open')] })
    const same = store.at(`${WORK}/Kept.md`)
    let settled = 0
    store.settled(() => settled++)
    shows(WORK, [kept, note('Plan.md', 'done'), note('New.md', 'open'), { ...kept, path: 'Board.canvas' }])
    expect(said(store.of(WORK))).toEqual(['Work:Kept.md:open', 'Work:Plan.md:done', 'Work:New.md:open'])
    expect(store.at(`${WORK}/Kept.md`)).toBe(same)
    expect(heard.map((one) => [one.path, said(one.removed), said(one.added)])).toEqual([
      ['Gone.md', ['Work:Gone.md:open'], []],
      ['Plan.md', ['Work:Plan.md:open'], ['Work:Plan.md:done']],
      ['New.md', [], ['Work:New.md:open']],
    ])
    await Promise.resolve()
    expect(settled).toBe(1)
  })
  test('follow a space that is renamed or goes', async () => {
    const notes = [note('Plan.md', 'open')]
    const { store, heard, shows } = await opened({ [WORK]: notes })
    store.spacesAre([{ root: WORK, name: 'Job' }])
    store.moving(WORK, '/spaces/Job', {}, true)
    shows('/spaces/Job', [...notes])
    expect(heard.map((one) => one.path)).toEqual([null, null])
    expect(said([store.at('/spaces/Job/Plan.md')!])).toEqual(['Job:Plan.md:open'])
    expect([store.of(WORK), store.of('/spaces/Job')[0]?.root]).toEqual([[], '/spaces/Job'])
    store.spacesAre([])
    expect([store.of('/spaces/Job'), heard.at(-1)?.path, heard.at(-1)?.removed.length]).toEqual([[], null, 1])
  })
  test('carry what is kept beside a note, and leave out what is locked', async () => {
    const { store, meta } = await opened({ [WORK]: [note('A.md', 'open'), note('B.md', 'open')] })
    meta['A.md'] = { icon: 'rocket' }
    store.described(`${WORK}/A.md`)
    expect(store.at(`${WORK}/A.md`)?.note).toEqual({ status: 'open', icon: 'rocket' })
    expect(said(store.openOf(WORK, (path) => path.endsWith('/A.md')))).toEqual(['Work:B.md:open'])
  })
})
test('whatever is saved, moved, deleted or switched to while answers are on their way, the index and the rows of every space end as the disk', async () => {
  for (let seed = 1; seed <= 250; seed++) {
    const roll = dice(seed)
    io.held = null
    io.later = roll(2) === 0
    io.disk.clear()
    io.out.clear()
    links.clear()
    roots = [`/w${seed}`, `/v${seed}`]
    for (const path of roots.flatMap((root) =>
      PLACES.flatMap((place) => NAMES.map((name) => `${root}/${place}${name}`)),
    ))
      if (roll(2)) io.disk.set(path, wordsOf(path, 'first'))
    store = new RowsStore({
      read: (root) => links.readOf(root),
      notes: (root) => links.notesIn(root),
      breathe: () => late(() => undefined),
    })
    const waiting: (() => void)[] = (io.held = [])
    const asked: unknown[] = [links.build(roots[0]!)]
    placed()
    for (let left = 1 + roll(12); left || waiting.length;) {
      if (left && (roll(2) || !waiting.length)) asked.push(step(roll, `t${left--}`))
      else waiting.splice(roll(waiting.length), 1)[0]?.()
      if (roll(3)) await (roll(2) ? vi.dynamicImportSettled() : null)
    }
    io.held = null
    for (const answer of waiting) answer()
    await Promise.all(asked)
    await store.whenRead()
    await vi.dynamicImportSettled()
    for (const root of roots) {
      const index = heldBy(await links.readOf(root))
      const fresh = spaceLinks()
      await fresh.build(root)
      expect(index, `index of ${root}`).toEqual(heldBy(fresh))
      const rows = store.of(root).map((row) => `${row.path} ${row.note.status as string}`)
      expect(rows.sort(), `rows of ${root}`).toEqual(index.notes.filter((note) => note.includes('.md ')))
    }
  }
}, 60_000)
test('what is saved while a link that became a file is still asked about is not lost', async () => {
  const path = '/w/A.md'
  io.held = null
  io.later = false
  io.disk.clear()
  io.out.clear()
  io.out.add(path)
  const index = spaceLinks()
  await index.build('/w')
  io.out.delete(path)
  io.disk.set(path, '#first')
  const waiting: (() => void)[] = (io.held = [])
  const back = index.cameBack(path, false)
  waiting.shift()?.()
  await vi.waitFor(() => expect(waiting).toHaveLength(1))
  io.disk.set(path, '#second')
  index.noteSaved(path, '#second')
  io.held = null
  for (const answer of waiting) answer()
  await back
  await vi.waitFor(() => expect(heldBy(index).notes).toEqual(['A.md second']))
})
test('only a change made on this device is told as its own, once however late an answer is, with what the note was and where, and none before the space is read', async () => {
  const at = (path: string) => `/o/${path}`
  io.held = null
  io.later = false
  io.disk.clear()
  io.out.clear()
  links.clear()
  roots = ['/o', '/p']
  for (const path of ['A.md', 'In/I.md']) io.disk.set(at(path), wordsOf('.md', 'Doing'))
  const reading: (() => void)[] = []
  store = new RowsStore({
    read: (root) => new Promise<void>((go) => reading.push(go)).then(() => links.readOf(root)),
    notes: (root) => links.notesIn(root),
    breathe: () => Promise.resolve(),
  })
  const own: string[] = []
  const said = (rows: readonly Row[]) =>
    rows.map((row) => `${row.root}/${row.path} ${row.note.status as string}`).join()
  store.watchOwn((one) => own.push(`${said(one.from?.rows ?? one.removed)} > ${said(one.added)}`))
  const save = (path: string, status: string, by: Parameters<typeof links.noteSaved>[2]) => {
    io.disk.set(at(path), wordsOf('.md', status))
    links.noteSaved(at(path), wordsOf('.md', status), by)
  }
  const moves = (kind: 'file' | 'folder', from: string, to: string, arrived?: true) => {
    goes(from, to)
    return links.follow({ op: 'moved', kind, from, to, root: '/o', ...(arrived && { arrived }) })
  }
  await links.build('/o')
  placed()
  save('A.md', 'Early', 'here')
  for (let read = 0; read < 2; read++) {
    await vi.waitFor(() => expect(reading.length).toBeGreaterThan(read))
    reading[read]?.()
  }
  await store.whenRead()
  save('A.md', 'Theirs', 'arrived')
  await moves('file', at('A.md'), at('B.md'), true)
  io.disk.set(at('C.md'), wordsOf('.md', 'Theirs'))
  await links.follow({ op: 'created', kind: 'file', path: at('C.md'), root: '/o', arrived: true })
  expect(own).toEqual([])
  save('B.md', 'Mine', 'here')
  save('B.md', 'Both', { before: wordsOf('.md', 'Mine'), after: wordsOf('.md', 'Last') })
  await moves('file', at('B.md'), at('D.md'))
  await moves('folder', at('In'), '/p/In')
  io.disk.set('/p/New/N.md', wordsOf('.md', 'New'))
  await links.follow({ op: 'created', kind: 'folder', path: '/p/New', root: '/p' })
  expect(own).toEqual([
    '/o/B.md Theirs > /o/B.md Mine',
    '/o/B.md Mine > /o/B.md Last',
    '/o/B.md Both > /o/D.md Both',
    '/o/In/I.md Doing > /p/In/I.md Doing',
    ' > /p/New/N.md New',
  ])
  own.length = 0
  const waiting: (() => void)[] = (io.held = [])
  save('X.md', 'Made', 'here')
  const back = links.follow({ op: 'created', kind: 'file', path: at('X.md'), root: '/o' })
  while (waiting.length) {
    waiting.pop()?.()
    await vi.dynamicImportSettled()
  }
  await back
  expect(own).toEqual([' > /o/X.md Made'])
})
