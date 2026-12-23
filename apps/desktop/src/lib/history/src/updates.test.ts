import { expect, test, vi } from 'vitest'

vi.mock('../../platform/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/api')>()),
  invoke: () => Promise.resolve([]),
  mustRead: () => Promise.resolve([]),
}))
vi.mock('../../sync-store/src/api', () => ({ sync: { tracked: () => ({ id: 'n1' }) } }))
const held = vi.hoisted(() => ({ events: null as unknown[] | null }))
vi.mock('../../accounts/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../accounts/src/api')>()),
  account: { accountToken: 't' },
  api: {
    noteActivity: () => (held.events ? Promise.resolve({ events: held.events }) : Promise.reject(new Error('404'))),
    noteVersions: () => Promise.resolve({ versions: [{ at: 5_000, size: 3, by: 'Mac' }] }),
  },
}))
vi.mock('./recovery.svelte', () => ({ recovery: {}, STORAGE_KEY: 'orden:recovery' }))
const { before, fromEvents, fromVersions, listedOf, standing, updatesOf } = await import('./updates')
const { importantOf } = await import('./api')
const ana = { id: 'u1', name: 'Ana Silva', avatar: 'a'.repeat(64) }
test('both shapes the server may answer read as the same updates', () => {
  const flat = fromEvents([
    { at: 3, kind: 'edited', by: ana, version: 3, changes: 4 },
    { at: 2, kind: 'shared', by: ana, to: 'Tom Baker', role: 'write' },
    { at: 1, kind: 'renamed', by: null, from: 'Old', to: 'New' },
  ])
  const nested = fromEvents([
    { at: 3, kind: 'edit', by: ana, detail: { version: 3, changes: 4 } },
    { at: 2, kind: 'share', by: ana, detail: { who: 'Tom Baker', role: 'write' } },
    { at: 1, kind: 'rename', by: null, detail: { from: 'Old', to: 'New' } },
  ])
  expect(nested).toEqual(flat)
  expect(flat.map((one) => [one.kind, one.who, one.changes, one.to ?? null])).toEqual([
    ['edited', 'Ana Silva', 4, null],
    ['shared', 'Ana Silva', 0, 'Tom Baker'],
    ['renamed', '', 0, 'New'],
  ])
  expect(flat[0]?.version?.at).toBe(3)
  expect(flat[0]?.avatar).toBe(ana.avatar)
})
test('a kind this app does not know yet is left out, not shown wrong', () => {
  expect(
    fromEvents([
      { at: 1, kind: 'teleported', by: ana },
      { at: 2, kind: 'locked', by: ana },
    ]),
  ).toHaveLength(1)
})
test('without the server list, saved versions by one writer close together merge into one edit', () => {
  const minute = 60_000
  const listed = fromVersions([
    { at: 100 * minute, size: 1, path: null, by: 'Mac' },
    { at: 90 * minute, size: 1, path: null, by: 'Mac' },
    { at: 80 * minute, size: 1, path: null, by: 'Phone' },
    { at: 10 * minute, size: 1, path: null, by: 'Phone' },
  ])
  expect(listed.map((one) => [one.who, one.changes, one.at])).toEqual([
    ['Mac', 2, 100 * minute],
    ['Phone', 1, 80 * minute],
    ['Phone', 1, 10 * minute],
  ])
})
test('an edit is marked against the version before it; other updates show the version standing then', () => {
  const listed = fromEvents([
    { at: 40, kind: 'locked', by: ana },
    { at: 30, kind: 'edited', by: ana, version: 30, changes: 2 },
    { at: 20, kind: 'shared', by: ana, to: 'link' },
    { at: 10, kind: 'created', by: ana, version: 10 },
  ])
  const [locked, edited, shared, created] = listed
  expect(before(listed, edited!)?.at).toBe(10)
  expect(standing(listed, locked!)?.at).toBe(30)
  expect(standing(listed, shared!)?.at).toBe(10)
  expect(before(listed, created!)).toBeNull()
})
test('an older server without the activity route falls back to the version list', async () => {
  held.events = null
  const listed = await listedOf('/s/Plan.md')
  expect(listed.map((one) => [one.kind, one.who])).toEqual([['edited', 'Mac']])
  held.events = [{ at: 9, kind: 'published', by: ana }]
  const updates = await updatesOf('/s/Plan.md')
  expect(updates).toEqual([
    {
      at: 9,
      kind: 'published',
      who: 'Ana Silva',
      avatar: ana.avatar,
      person: 'u1',
      changes: 0,
      from: undefined,
      to: undefined,
      role: undefined,
    },
  ])
  expect('version' in (updates[0] ?? {})).toBe(false)
})
test('the activity summary merges a run of edits by one person, whatever the gap', () => {
  const merged = importantOf(
    fromEvents([
      { at: 9, kind: 'edited', by: ana, changes: 2 },
      { at: 5, kind: 'edited', by: ana, changes: 3 },
      { at: 4, kind: 'locked', by: ana },
      { at: 3, kind: 'edited', by: ana, changes: 1 },
    ]),
  )
  expect(merged.map((one) => [one.kind, one.at, one.changes])).toEqual([
    ['edited', 9, 5],
    ['locked', 4, 0],
    ['edited', 3, 1],
  ])
})
test('asking for an update while the view is open moves to it instead of reopening', async () => {
  const { hearAsked, showUpdates, takeAsked } = await import('./api')
  const { providePort } = await import('@orden/contracts')
  const port = { open: false, at: null, historyOpen: false, space: null, show: () => undefined }
  const unprovide = providePort('settings.window', port)
  const heard: (number | null)[] = []
  const stop = hearAsked((at) => heard.push(at))
  showUpdates(7)
  expect([port.historyOpen, heard]).toEqual([true, []])
  expect(takeAsked()).toBe(7)
  showUpdates(9)
  expect(heard).toEqual([9])
  expect(takeAsked()).toBeNull()
  stop()
  unprovide()
})
