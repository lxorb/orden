import { expect, test, vi } from 'vitest'

const io = vi.hoisted(() => ({ held: null as (() => void)[] | null }))
const said = (path: string) => `disk-${path.replace('/w/', '').replace(/\W/g, '-')}`
const wordsOf = (path: string, tag: string) =>
  path.endsWith('.md') ? `#${tag}` : JSON.stringify({ nodes: [], edges: [], orden: { version: 1, icon: tag } })
const NOTES = ['A.md', 'B.md', 'Sub/C.md', 'Sup/C.md']
const PLANES = ['P.canvas', 'K.pages', 'Sub/Q.canvas', 'Sup/Q.canvas']
const late = async <T>(answer: T): Promise<T> => {
  await new Promise<void>((go) => (io.held ? io.held.push(go) : go()))
  return answer
}
vi.mock('../../platform/src/api', async (original) => ({
  ...(await original<typeof import('../../platform/src/api')>()),
  isNative: true,
  keptShaped: () => false,
  onDisk: () => late(true),
  staysInItsSpace: (path: string) => late(path !== '/w/Out.md'),
  readText: (path: string) => late(path === '/w/B.md' ? null : wordsOf(path, said(path))),
  look: (path: string) => late({ kind: 'text', text: wordsOf(path, said(path)) }),
  invoke: async (command: string, { root }: { root: string }) => {
    if (command !== 'scan_links') return null
    if (root === '/w/Sup') return late(null)
    const { scanNote } = await import('@orden/scan/note')
    const { scanCanvas } = await import('@orden/scan/canvas')
    const inside = (all: string[]) =>
      all.flatMap((path) => (`/w/${path}`.startsWith(`${root}/`) ? [`/w/${path}`.slice(root.length + 1)] : []))
    const words = (path: string) => wordsOf(path, said(`${root}/${path}`))
    const notes = inside(NOTES).map((path) => scanNote(path, words(path)))
    const planes = inside(PLANES).map((path) => scanCanvas(path, words(path)))
    return late({ notes: [...notes, ...planes], files: inside(PLANES), away: inside(['Out.md']) })
  },
}))
vi.mock('../../crate/src/api', () => ({
  scanSpace: () =>
    late([...NOTES, ...PLANES].map((path) => ({ path: `/w/${path}`, dir: false, size: 1, mtime: 1, mark: 'm' }))),
}))
const { spaceLinks } = await import('./api')
const { scanNote } = await import('@orden/scan/note')
const { startup } = await import('../../launch/src/api')
void startup.shown()
type Links = ReturnType<typeof spaceLinks>
type Act = (links: Links) => unknown
const calm = async () => {
  for (let turn = 0; turn < 8; turn++) await new Promise((go) => setImmediate(go))
}
function dice(seed: number) {
  let state = seed
  return (most: number) => (state = (state * 48271) % 2147483647) % most
}
function actsOf(roll: (most: number) => number, catches: boolean): Act[] {
  const one = <T>(all: readonly T[]): T => all[roll(all.length)]!
  const moves = [
    ['A.md', 'B.md'],
    ['B.md', 'A.md'],
    ['A.md', 'Sub/C.md'],
    ['Sub', 'Sup'],
    ['Sup', 'Sub'],
    ['P.canvas', 'Sub/Q.canvas'],
  ] as const
  const acts = Array.from({ length: 3 + roll(8) }, (_, at): Act => {
    const path = `/w/${one([...NOTES, ...PLANES, 'Out.md'])}`
    const plane = `/w/${one(PLANES)}`
    const [from, to] = one(moves)
    return one<Act>([
      (links) => links.noteSaved(path, wordsOf(path, `said-${at}`)),
      (links) => links.noteSaved(path, wordsOf(path, `said-${at}`)),
      (links) => links.canvasRead(plane, wordsOf(plane, `said-${at}`)),
      (links) => links.noteGone(path),
      (links) => links.noteGone('/w/Sub'),
      (links) => links.notesMoved(`/w/${from}`, `/w/${to}`),
      (links) => links.cameBack(path, false),
      (links) => links.cameBack('/w/K.pages.pdf', false),
      (links) => links.cameBack('/w/Sub', true),
      (links) => links.cameBack('/w/Sup', true),
      (links) => links.indexed('/w', [scanNote('A.md', `#said-${at}`)]),
      (links) => links.fileWritten('/w', 'pic.png'),
      (links) => links.named('/w', PLANES),
    ])
  })
  if (catches) acts.splice(roll(acts.length), 0, (links) => links.catchUp('/w'))
  return acts
}
const state = (links: Links) => ({
  notes: links
    .held()
    .map((note) => `${note.path} ${note.icon ?? note.tags.join()}`)
    .sort(),
  files: links.index(null).files,
})
test('answers that come late, in any order, leave the index as if each had come at once', async () => {
  for (let seed = 1; seed <= 400; seed++) {
    const roll = dice(seed)
    const catches = seed % 2 === 0
    const acts = actsOf(roll, catches)
    io.held = null
    const calmly = spaceLinks()
    await calmly.build('/w')
    for (const act of acts) {
      act(calmly)
      await calm()
    }
    const waiting: (() => void)[] = []
    const late = spaceLinks()
    if (catches) await late.build('/w')
    io.held = waiting
    const building = { done: catches }
    if (!catches) void late.build('/w').then(() => (building.done = true))
    for (let next = 0; next < acts.length || waiting.length || !building.done;) {
      if (next < acts.length && (roll(2) || !waiting.length)) acts[next++]?.(late)
      else waiting.splice(roll(waiting.length || 1), 1)[0]?.()
      await calm()
    }
    expect(state(late), `seed ${seed}`).toEqual(state(calmly))
  }
}, 60_000)
