import { providePort, workspaceNotes } from '@orden/contracts'
import { expect, test, vi } from 'vitest'
import { scanNote } from '@orden/scan/note'
import { withLook } from './look'

const ROOT = '/space'
const at = (path: string) => `${ROOT}/${path}`
let notes: Record<string, string> = {}
let files: string[] = []
vi.mock('../src/lib/platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/lib/platform/src/tauri')>()),
  invoke: withLook((command: string, args?: { path?: string; content?: string }) => {
    const path = args?.path?.slice(ROOT.length + 1) ?? ''
    if (command === 'scan_links')
      return Promise.resolve({ notes: Object.entries(notes).map(([one, text]) => scanNote(one, text)), files })
    if (command === 'write_note') notes[path] = args?.content ?? ''
    return Promise.resolve(command === 'read_note' ? (notes[path] ?? null) : undefined)
  }),
}))
let compared = 0
vi.mock('@orden/editor', async (importOriginal) => {
  const real = await importOriginal<typeof import('@orden/editor')>()
  const resolveFile = (...args: Parameters<typeof real.resolveFile>) => {
    compared += args[0].files.length
    return real.resolveFile(...args)
  }
  return { ...real, resolveFile }
})
let folds = 0
vi.mock('@orden/markdown/links', async (importOriginal) => {
  const real = await importOriginal<typeof import('@orden/markdown/links')>()
  const foldName = (name: string) => {
    folds++
    return real.foldName(name)
  }
  return { ...real, foldName }
})
const { links } = await import('../src/lib/link-index/src/api')
const { startup } = await import('../src/lib/launch/src/api')
void startup.shown()
providePort('workspace.notes', {
  ...workspaceNotes(),
  changeText: (path, make) => {
    const before = notes[path.slice(ROOT.length + 1)] ?? ''
    const after = make(before) ?? before
    notes[path.slice(ROOT.length + 1)] = after
    return Promise.resolve({ kind: 'written', before, after })
  },
})
const MANY = 1000
const each = <T>(make: (one: number) => T) => Array.from({ length: MANY }, (_, one) => make(one))
async function space(now: [string, string][], others: string[] = []) {
  notes = Object.fromEntries(now)
  files = others
  await links.build(ROOT)
  compared = 0
  folds = 0
}
async function moving(from: string, to: string): Promise<number> {
  for (const [path, text] of Object.entries(notes))
    if (path.startsWith(`${from}/`)) notes[`${to}${path.slice(from.length)}`] = text
  return links.retarget(at(from), at(to), ROOT, () => null, { moved: true })
}
test('a large folder moved compares each picture link with a handful of files, not the whole space', async () => {
  await space(
    each((one) => [`Journal/Day ${one}.md`, `![](../assets/p${one}.png) ![](../assets/q${one}.png)`]),
    each((one) => [`assets/p${one}.png`, `assets/q${one}.png`]).flat(),
  )
  expect(await moving('Journal', 'Diary')).toBe(0)
  expect(compared).toBeLessThanOrEqual(4 * MANY)
  await space(
    each((one) => [`Export/Page ${one}/Page ${one}.md`, '![](image.png) ![](image%201.png)']),
    each((one) => [`Export/Page ${one}/image.png`, `Export/Page ${one}/image 1.png`]).flat(),
  )
  expect(await moving('Export', 'Archive/Export')).toBe(0)
  expect(compared).toBeLessThanOrEqual(4 * MANY)
})
test('a large folder moved orders the notes by name once, however many it rewrites', async () => {
  await space(each((one) => [`Journal/Day ${one}.md`, `[[Journal/Day ${(one + 1) % MANY}]]`]))
  const before = links.namesBuilt
  expect(await moving('Journal', 'Diary')).toBe(MANY)
  expect(notes['Diary/Day 0.md']).toBe('[[Diary/Day 1]]')
  expect(links.namesBuilt - before).toBeLessThanOrEqual(2)
})
test('notes that share a name are read by name a handful of times each, in a move and in a backlink', async () => {
  await space([
    ...each((one): [string, string] => [`Export/Page ${one}/index.md`, `[[Page ${(one + 1) % MANY}/index]]`]),
    ...each((one): [string, string] => [`Other/O ${one}.md`, `[[Export/Page ${one}/index]]`]),
  ])
  links.noteSaved(at('Other/O 1.md'), '[[Export/Page 1/index]] more')
  folds = 0
  const into = links.backlinks(at('Export/Page 5/index.md')).map((one) => one.path)
  expect(into.sort()).toEqual(['Export/Page 4/index.md', 'Other/O 5.md'])
  expect(folds).toBeLessThan(15 * MANY)
  folds = 0
  expect(await moving('Export', 'Archive/Export')).toBe(0)
  expect(folds).toBeLessThan(40 * MANY)
})
