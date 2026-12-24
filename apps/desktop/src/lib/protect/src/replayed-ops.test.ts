import { beforeEach, expect, test, vi } from 'vitest'
import '../test/storage'

const { rehomes, moves } = vi.hoisted(() => ({
  rehomes: [] as (() => void)[],
  moves: [] as { from: string; to: string }[],
}))
vi.mock('../../platform/src/api', async (original) => ({
  ...(await original<typeof import('../../platform/src/api')>()),
  readDisk: () => Promise.resolve({ kind: 'there', value: [{ id: 'trash-1' }] }),
  invoke: (command: string, args: { from: string; to: string }) => {
    if (command !== 'rehome_snapshots') return Promise.reject(new Error('no backend'))
    moves.push(args)
    return new Promise((done) => rehomes.push(() => done(0)))
  },
}))
const page = new EventTarget()
vi.stubGlobal('window', page)
const { Protection, STORAGE_KEY } = await import('./protection.svelte')
const { keepingShared } = await import('../../file-ops/src/api')
const ROOT = '/space'
const DIARY = `${ROOT}/Diary.md`
const PLANS = `${ROOT}/Plans.md`
const OLD = `${ROOT}/Old/Diary.md`
const told = () => page.dispatchEvent(Object.assign(new Event('storage'), { key: STORAGE_KEY }))
beforeEach(() => {
  localStorage.clear()
  rehomes.length = moves.length = 0
})
test('moves another window made and this one hears leave the locks where that window put them', () => {
  const second = new Protection()
  const main = new Protection()
  second.set(ROOT, DIARY, 'password')
  second.set(ROOT, PLANS, 'device')
  const first = { op: 'moved', from: DIARY, to: OLD, kind: 'file', root: ROOT, into: ROOT } as const
  const then = {
    op: 'moved',
    from: PLANS,
    to: DIARY,
    kind: 'file',
    root: ROOT,
    into: ROOT,
  } as const
  keepingShared(second)(first)
  keepingShared(second)(then)
  told()
  keepingShared(main)({ ...first, heard: true })
  keepingShared(main)({ ...then, heard: true })
  told()
  expect(main.ways(ROOT)).toEqual({ 'Old/Diary.md': 'password', 'Diary.md': 'device' })
  expect(main.agentsMay(DIARY)).toBe(false)
  expect(new Protection().ways(ROOT)).toEqual({ 'Old/Diary.md': 'password', 'Diary.md': 'device' })
})
test('a note renamed onto a deleted note’s name while its lock is still being buried keeps its lock', async () => {
  const protection = new Protection()
  protection.set(ROOT, DIARY, 'password')
  protection.set(ROOT, PLANS, 'device')
  const going = protection.gone(DIARY, ROOT, 'trash-1')
  for (let at = 0; at < 20 && !rehomes.length; at++) await new Promise((go) => setTimeout(go, 0))
  protection.moved(PLANS, DIARY, ROOT)
  rehomes.shift()?.()
  await going
  expect(protection.ways(ROOT)).toEqual({ 'Diary.md': 'device' })
  expect(protection.agentsMay(DIARY)).toBe(false)
})
test('a note deleted again while its versions are still coming back takes them along, and keeps its lock', async () => {
  const protection = new Protection()
  const moved = async () => {
    await vi.waitFor(() => expect(rehomes).toHaveLength(1))
    rehomes.shift()?.()
  }
  protection.set(ROOT, DIARY, 'password')
  const first = protection.gone(DIARY, ROOT, 'note-id')
  await moved()
  await first
  const back = protection.cameBack(DIARY, ROOT, 'note-id')
  await vi.waitFor(() => expect(rehomes).toHaveLength(1))
  protection.moved(DIARY, OLD, ROOT)
  const second = protection.gone(OLD, ROOT, 'note-id')
  await vi.waitFor(() => expect(protection.ways(ROOT)).toEqual({}))
  for (let at = 0; at < 3; at++) await moved()
  await Promise.all([back, second])
  const [, , buried, last] = moves
  expect(last).toEqual({ from: DIARY, to: buried?.to })
  void protection.cameBack(OLD, ROOT, 'note-id')
  await vi.waitFor(() => expect(protection.locked(OLD)).toBe(true))
  await moved()
})
test('a locked note is locked before its file is back, and leaves no lock where it does not land', async () => {
  const protection = new Protection()
  protection.set(ROOT, DIARY, 'password')
  const going = protection.gone(DIARY, ROOT, 'trash-1')
  await vi.waitFor(() => expect(rehomes).toHaveLength(1))
  rehomes.shift()?.()
  await going
  const restoring = (landed: string | null) =>
    protection.returning('trash-1', ROOT, DIARY, 'file', async () => {
      expect(new Protection().locked(DIARY)).toBe(true)
      return Promise.resolve(landed)
    })
  await expect(
    protection.returning('trash-1', ROOT, DIARY, 'file', () => Promise.reject(new Error('in use'))),
  ).rejects.toThrow('in use')
  await restoring(null)
  expect(protection.ways(ROOT)).toEqual({})
  await restoring(OLD)
  expect(protection.ways(ROOT)).toEqual({})
  await restoring(DIARY)
  expect(protection.ways(ROOT)).toEqual({ 'Diary.md': 'password' })
})
