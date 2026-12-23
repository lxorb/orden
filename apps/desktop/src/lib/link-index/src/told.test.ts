import { expect, test, vi } from 'vitest'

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
const listed = (root: string) =>
  [...io.disk].flatMap(([path, words]) => (path.startsWith(`${root}/`) ? [[path.slice(root.length + 1), words]] : []))
vi.mock('../../platform/src/api', async (original) => ({
  ...(await original<typeof import('../../platform/src/api')>()),
  isNative: true,
  keptShaped: () => false,
  onDisk: (path: string) => late(() => (io.disk.has(path) ? 'there' : 'gone')),
  staysInItsSpace: (path: string) => late(() => !io.out.has(path)),
  readText: (path: string) => late(() => io.disk.get(path) ?? null),
  look: (path: string) =>
    late(() => (io.disk.has(path) ? { kind: 'text', text: io.disk.get(path) } : { kind: 'gone' })),
  invoke: async (command: string, { root }: { root: string }) => {
    if (command !== 'scan_links') return null
    const { indexed } = await import('@orden/scan/indexed')
    return late(() => {
      const all = listed(root) as [string, string][]
      const notes = all.flatMap(([path, words]) => indexed(path, words, { size: 1, mtime: 1, ctime: 1 }) ?? [])
      return {
        notes,
        files: all.flatMap(([path]) => (path.endsWith('.md') ? [] : [path])),
        away: [...io.out].flatMap((path) => (path.startsWith(`${root}/`) ? [path.slice(root.length + 1)] : [])),
      }
    })
  },
}))
vi.mock('../../crate/src/api', () => ({
  scanSpace: () =>
    late(() => listed('/w').map(([path, mark]) => ({ path: `/w/${path}`, dir: false, size: 1, mtime: 1, mark }))),
}))
const { spaceLinks } = await import('./api')
const { Told } = await import('./told')
const { startup } = await import('../../launch/src/api')
void startup.shown()
type Links = ReturnType<typeof spaceLinks>
const PLACES = ['', 'Sub/', 'Sub/In/'].map((folder) => `/w/${folder}`)
const NAMES = ['A.md', 'P.canvas', 'pic.png']
const wordsOf = (path: string, tag: string) =>
  path.endsWith('.md') ? `#${tag}` : JSON.stringify({ nodes: [], edges: [], orden: { version: 1, icon: tag } })
function dice(seed: number) {
  let state = seed
  return (most: number) => (state = (state * 48271) % 2147483647) % most
}
function changed(roll: (most: number) => number, tag: string): ((links: Links) => unknown) | null {
  const one = (all: readonly string[]) => all[roll(all.length)]!
  const path = one(PLACES) + one(NAMES)
  const words = wordsOf(path, tag)
  const kind = roll(7)
  if (kind === 0) return (links) => links.catchUp('/w')
  if (kind === 1 || kind === 5) {
    io.disk.delete(path)
    return (links) => (kind === 1 ? links.noteGone(path) : links.catchUp('/w'))
  }
  if (kind === 6) {
    io.disk.delete(path)
    io.out.add(path)
    return (links) => links.cameBack(path, false)
  }
  if (kind < 4) {
    io.disk.set(path, words)
    const known = !io.out.delete(path)
    return (links) => (kind === 2 && known ? links.noteSaved(path, words) : links.cameBack(path, false))
  }
  const folder = roll(2) === 0
  const from = folder ? one(['/w/Sub', '/w/Sup', '/w/Sub/In']) : path
  const to = folder ? one(['/w/Sub', '/w/Sup', '/w/New']) : `${one(PLACES)}${roll(9)}${path.replace(/.*\//, '')}`
  const goes = [...io.disk].filter(([held]) => held === from || held.startsWith(`${from}/`))
  const taken = [...io.disk.keys(), ...io.out].some((held) => held === to || held.startsWith(`${to}/`))
  if (!goes.length || taken || `${to}/`.startsWith(`${from}/`)) return null
  for (const [held] of goes) io.disk.delete(held)
  for (const held of [...io.out]) if (held.startsWith(`${from}/`)) io.out.add(to + held.slice(from.length)).delete(held)
  for (const [held, said] of goes) io.disk.set(to + held.slice(from.length), said)
  return (links) => links.follow({ op: 'moved', kind: folder ? 'folder' : 'file', from, to, root: '/w' })
}
const state = (links: Links) => ({
  notes: links
    .held()
    .map((note) => `${note.path} ${note.icon ?? note.tags.join()}`)
    .sort(),
  files: links.index(null).files,
})
test('whatever is saved, moved or deleted while answers are on their way, the index ends as the disk', async () => {
  for (let seed = 1; seed <= 150; seed++) {
    const roll = dice(seed)
    io.held = null
    io.later = roll(2) === 0
    io.disk.clear()
    io.out.clear()
    for (const path of PLACES.flatMap((place) => NAMES.map((name) => place + name)))
      if (roll(2)) io.disk.set(path, wordsOf(path, 'first'))
    const links = spaceLinks()
    if (roll(2)) await links.build('/w')
    const waiting: (() => void)[] = (io.held = [])
    const asked: unknown[] = links.rootOf() === null ? [links.build('/w')] : []
    for (let left = 1 + roll(10); left || waiting.length;) {
      if (left && (roll(2) || !waiting.length)) asked.push(changed(roll, `${left--}`)?.(links))
      else waiting.splice(roll(waiting.length), 1)[0]?.()
      await vi.dynamicImportSettled()
    }
    await Promise.all(asked)
    io.held = null
    const fresh = spaceLinks()
    await fresh.build('/w')
    expect(state(links), `seed ${seed}`).toEqual(state(fresh))
  }
}, 60_000)
test('what is saved while a link that became a file is still asked about is not lost', async () => {
  const path = '/w/A.md'
  io.held = null
  io.later = false
  io.disk.clear()
  io.out.clear()
  io.out.add(path)
  const links = spaceLinks()
  await links.build('/w')
  io.out.delete(path)
  io.disk.set(path, '#first')
  const waiting: (() => void)[] = (io.held = [])
  const back = links.cameBack(path, false)
  waiting.shift()?.()
  await vi.waitFor(() => expect(waiting).toHaveLength(1))
  io.disk.set(path, '#second')
  links.noteSaved(path, '#second')
  io.held = null
  for (const answer of waiting) answer()
  await back
  await vi.waitFor(() => expect(state(links).notes).toEqual(['A.md second']))
})
test('a file found deleted goes, though its folder was asked about since and says nothing of it', () => {
  const told = new Told((path) => path)
  told.say({ files: ['Sup/a.png', 'Sup/b.png'] })
  const whole = told.ask('')
  const folder = told.ask('Sup')
  folder({ files: ['Sup/a.png'], away: [] })
  whole({ gone: ['Sup/a.png', 'Sup/b.png'] })
  expect(told.files.list()).toEqual(['Sup/a.png'])
})
