import type { Row } from '@orden/bases'
import { withProperties } from '@orden/bases/agent'
import { beforeEach, expect, test, vi } from 'vitest'
import { tick } from 'svelte'
import { stillWriting, written } from '../../parting/src/api'
import type { OwnChange } from '../../rows/src/api'
import { memoryStorage } from '../../../../test/disk'
import { noteRowsOf } from '@orden/scan/rows'

vi.stubGlobal('localStorage', memoryStorage())
const ROOT = '/s/Shared'
const SPACE = { id: 'shared', name: 'Shared', root: ROOT }
const { files, notes, moved, told } = vi.hoisted(() => ({
  files: new Map<string, string>(),
  notes: new Map<string, string>(),
  moved: [] as string[],
  told: [] as string[],
}))
const rowsIn = (path: string): Row[] => {
  const text = notes.get(path)
  return text === undefined ? [] : noteRowsOf(SPACE, path, text)
}
vi.mock('../../workspace/src/api', () => ({
  writeUnasked: async (_ws: unknown, changes: { path: string; make: (now: string) => string | null }[]) => {
    for (const { path, make } of changes) rewritten(path.slice(ROOT.length + 1), make)
    return { written: changes.length, left: [] }
  },
  workspace: {
    spaces: [SPACE],
    tabs: [],
    get files() {
      return [...files.keys()].map((path) => ({ path, name: path.split('/').at(-1) }))
    },
    activeSpace: SPACE,
    move: async (from: string, to: string) => {
      const [was, now] = [from.slice(ROOT.length + 1), `${to}/${from.split('/').at(-1)}`.slice(ROOT.length + 1)]
      const rows = rowsIn(was)
      notes.set(now, notes.get(was) ?? '')
      notes.delete(was)
      moved.push(now)
      heardChange({ root: ROOT, path: now, removed: [], added: rowsIn(now), from: { root: ROOT, path: was, rows } })
    },
    undone: { stack: [] },
  },
}))
vi.mock('../../gates/src/api', () => ({ basesOn: () => true }))
vi.mock('../../rows/src/api', async () => ({
  changed: (text: string, _row: Row, { note }: { note: Record<string, never> }) => withProperties(text, note),
  guardedAt: (base: unknown) => base,
  rows: {
    ready: true,
    whenRead: async () => undefined,
    of: () => [...notes.keys()].flatMap(rowsIn),
    watchOwn: (listener: typeof heardChange) => (heardChange = listener),
  },
}))
vi.mock('../../platform/src/api', async (original) => ({
  ...(await original<typeof import('../../platform/src/api')>()),
  invoke: async () => undefined,
  fileThere: async (path: string) => notes.has(path.slice(ROOT.length + 1)),
  readText: async (path: string) => files.get(path) ?? null,
}))
vi.mock('../../notify/src/api', () => ({ notify: (_base: string, words: string) => told.push(words) }))
let heardChange: (change: OwnChange) => void
function rewritten(path: string, make: (now: string) => string | null) {
  const removed = rowsIn(path)
  notes.set(path, make(notes.get(path) ?? '') ?? '')
  heardChange({ root: ROOT, path, removed, added: rowsIn(path) })
}
const edited = (path: string, change: Record<string, never>) => rewritten(path, (now) => withProperties(now, change))
const sets = (path: string, status: string) => edited(path, { status } as never)
const inside = (folder: string) => `filters: file.inFolder("${folder}")\n`
const rules = (rows: string, filters = '') => `${filters}views: []\norden:\n  automations:\n${rows}`
const when = (status: string, does: string) => `    - when: { property: status, is: ${status} }\n${does}`
const BASES = {
  In: rules('    - when: added\n      move: Out\n', inside('Inbox')),
  Out: rules('    - when: added\n      move: Inbox\n', inside('Out')),
  Filed: rules(when('Done', '      set: { status: Filed }\n')),
  Undone: rules(when('Filed', '      set: { status: Done }\n')),
  Closed: rules(when('Closed', '      set: { finished: "yes" }\n      move: Archive\n      notify: Closed\n')),
  Told: rules(when('Told', '      notify: Told\n')),
}
for (const [name, text] of Object.entries(BASES)) files.set(`${ROOT}/${name}.base`, text)
await (await import('./api')).startRunner()
await tick()
beforeEach(() => {
  notes.clear()
  moved.length = 0
  told.length = 0
  notes.set('Inbox/a.md', '---\nstatus: Doing\n---\n')
})
test('two bases that answer each other each run once for one change', async () => {
  heardChange({ root: ROOT, path: 'Inbox/a.md', removed: [], added: rowsIn('Inbox/a.md') })
  await written()
  expect(moved).toEqual(['Out/a.md', 'Inbox/a.md'])
  sets('Inbox/a.md', 'Done')
  await written()
  expect(notes.get('Inbox/a.md')).toContain('status: Done')
})
test('what another device changed between two changes made here is not taken for one of them', async () => {
  sets('Inbox/a.md', 'Waiting')
  notes.set('Inbox/a.md', '---\nstatus: Told\n---\n')
  edited('Inbox/a.md', { tone: 'red' } as never)
  await written()
  expect(told).toEqual([])
})
test('a change is still at work until its automations ran, and one of a note gone by then runs none', async () => {
  sets('Inbox/a.md', 'Told')
  expect(stillWriting()).toBe(true)
  await written()
  expect(told).toEqual(['Told'])
  sets('Inbox/a.md', 'Doing')
  await written()
  sets('Inbox/a.md', 'Told')
  notes.delete('Inbox/a.md')
  await written()
  expect(told).toEqual(['Told'])
})
