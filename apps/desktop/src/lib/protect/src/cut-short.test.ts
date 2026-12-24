import { expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/disk'

const ROOT = '/s'
type Notes = Record<string, 'password' | 'device'>
const world = {
  left: Infinity,
  off: false,
  refuses: false,
  versions: [] as string[],
  trash: null as string | null,
  landed: [] as number[],
  taken: '',
  unread: false,
}
function step(refusable = false) {
  if (world.off) throw new Error('the power is off')
  if (world.left-- > 0) return
  if (world.refuses && !refusable) {
    world.left = 0
    return
  }
  world.off = !world.refuses
  world.left = Infinity
  throw new Error(world.refuses ? 'in use' : 'the power went')
}
const written = new Map<string, string>()
const storage = memoryStorage(written)
written.set = (key, text) => {
  step()
  return Map.prototype.set.call(written, key, text) as typeof written
}
vi.stubGlobal('localStorage', storage)
vi.mock('../../platform/src/api', async (original) => ({
  ...(await original<typeof import('../../platform/src/api')>()),
  onDisk: (path: string) => Promise.resolve(path === world.taken ? 'there' : 'gone'),
  readDisk: () =>
    Promise.resolve(
      world.unread ? { kind: 'unread' } : { kind: 'there', value: world.trash === null ? [] : [{ id: 't' }] },
    ),
  invoke: async (_: string, { from, to }: { from: string; to: string }) => {
    for (const [at, one] of world.versions.entries()) {
      if (one !== from && !one.startsWith(`${from}/`)) continue
      await Promise.resolve()
      step(true)
      world.versions[at] = to + one.slice(from.length)
    }
    return 0
  },
}))
async function started() {
  vi.resetModules()
  const { protection } = await import('./api')
  await protection.finishLeft()
  return protection
}
type Protected = Awaited<ReturnType<typeof started>>
async function deleted(protection: Protected, path: string) {
  step()
  world.trash = path
  await (path === ROOT ? protection.forget(ROOT, 't') : protection.gone(path, ROOT, 't'))
}
const landsAt = (path: string) => (path === world.taken ? path.replace('.md', ' 2.md') : path)
const putBack = (protection: Protected, path: string) =>
  protection.returning('t', ROOT, path, path.endsWith('.md') ? 'file' : 'folder', async () => {
    step()
    world.trash = null
    const to = landsAt(path)
    world.landed.push(protection.covering(to).length)
    await protection.cameBack(to, ROOT, 't')
    return to
  })
const bareUnder = (protection: Protected) =>
  world.versions.filter((one) => one.startsWith(`${ROOT}/`) && !protection.covering(one).length)
const locksOf = (protection: Protected) => protection.ways(ROOT)
async function cut(at: number, refuses: boolean, path: string, was: Notes, had: string[], taken = '') {
  Object.assign(world, { left: Infinity, off: false, trash: null, versions: [...had], landed: [], taken })
  storage.clear()
  const before = await started()
  for (const [key, way] of Object.entries(was)) before.set(ROOT, key ? `${ROOT}/${key}` : ROOT, way)
  Object.assign(world, { left: at, refuses })
  await deleted(before, path).catch(() => undefined)
  const bareNow = world.off ? [] : bareUnder(before)
  if (!world.off) await putBack(before, path).catch(() => undefined)
  const whole = !world.off && world.left !== Infinity
  if (refuses && !whole) {
    await deleted(before, path)
    await putBack(before, path)
  }
  Object.assign(world, { left: Infinity, off: false })
  const after = await started()
  const back = world.trash === null && !world.landed.length ? path : landsAt(path)
  const notes = had.map((one) => (one === path ? back : one))
  const ways = back === path ? was : { [back.slice(ROOT.length + 1)]: was[path.slice(ROOT.length + 1)] }
  const bare = [...bareNow, ...bareUnder(after)]
  const open = world.trash === null && JSON.stringify(locksOf(after)) !== JSON.stringify(ways) ? locksOf(after) : null
  const half =
    world.trash !== null &&
    Object.keys(locksOf(after)).length > 0 !== world.versions.some((one) => one.startsWith(ROOT))
  if (world.trash !== null) await putBack(after, path)
  const left = ['buried', 'buried-history', 'crossing'].map((one) => storage.getItem(`orden:protected-${one}`) ?? '{}')
  expect({
    at,
    bare,
    open,
    half,
    ways: locksOf(after),
    versions: world.versions,
    unlocked: world.landed.includes(0),
    left,
  }).toEqual({
    at,
    bare: [],
    open: null,
    half: false,
    ways,
    versions: notes,
    unlocked: false,
    left: ['{}', '{}', '{}'],
  })
  return whole
}
const cases: [string, string, Notes, string[]][] = [
  ['a note', '/s/Diary.md', { 'Diary.md': 'password' }, ['/s/Diary.md']],
  [
    'a folder',
    '/s/Private',
    { Private: 'password', 'Private/Deep/b.md': 'device' },
    ['/s/Private/a.md', '/s/Private/Deep/b.md'],
  ],
  ['a space', ROOT, { '': 'password' }, ['/s/a.md', '/s/b.md']],
]
test.each(cases.flatMap(([name, ...rest]) => [false, true].map((refuses) => [name, refuses, ...rest] as const)))(
  '%s deleted and put back keeps its locks and its versions wherever that is cut short, a refusal instead: %s',
  async (_, refuses, path, ways, notes) => {
    let at = 0
    while (!(await cut(at, refuses, path, ways, notes))) at++
    expect(at).toBeGreaterThan(5)
  },
)
test('a note whose place was taken meanwhile keeps its lock and its versions at the name it gets, wherever that is cut short once the delete is recorded', async () => {
  const RECORDED = 3
  let at = RECORDED
  while (!(await cut(at, false, '/s/Diary.md', { 'Diary.md': 'password' }, ['/s/Diary.md'], '/s/Diary.md'))) at++
  expect(at).toBeGreaterThan(5)
})
test('a window that starts while a locked note comes back under another name leaves the rest to the first', async () => {
  storage.clear()
  Object.assign(world, { left: Infinity, off: false, trash: null, versions: ['/s/Diary.md'] })
  const first = await started()
  first.set(ROOT, '/s/Diary.md', 'password')
  await deleted(first, '/s/Diary.md')
  const second = await started()
  let finished: Promise<void> | undefined
  await first.returning('t', ROOT, '/s/Diary.md', 'file', async () => {
    world.trash = null
    finished = second.finishLeft()
    await new Promise((soon) => setTimeout(soon, 5))
    await first.cameBack('/s/Diary 2.md', ROOT, 't')
    return '/s/Diary 2.md'
  })
  await finished
  expect([world.versions, (await started()).ways(ROOT)]).toEqual([['/s/Diary 2.md'], { 'Diary 2.md': 'password' }])
})
test('a locked note comes back whole though the trash could not be read and Orden ended right after', async () => {
  storage.clear()
  Object.assign(world, { left: Infinity, off: false, trash: null, versions: ['/s/Diary.md'], taken: '' })
  const before = await started()
  before.set(ROOT, '/s/Diary.md', 'password')
  await deleted(before, '/s/Diary.md')
  world.unread = true
  const cutOff = before.returning('t', ROOT, '/s/Diary.md', 'file', () => {
    Object.assign(world, { trash: null, off: true })
    return Promise.reject(new Error('the power went'))
  })
  await expect(cutOff).rejects.toThrow('the power went')
  Object.assign(world, { off: false, unread: false })
  expect([(await started()).ways(ROOT), world.versions]).toEqual([{ 'Diary.md': 'password' }, ['/s/Diary.md']])
})
