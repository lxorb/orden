import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, test, vi } from 'vitest'

const world = vi.hoisted((): { who: string | null; gone: string } => ({ who: '', gone: '' }))
vi.mock('../../accounts/src/api', () => ({
  account: {
    get who() {
      return world.who
    },
    whoIsIn: () => world.who,
    isGone: (who: string) => ['', world.gone].includes(who),
    forgetWithSession: () => undefined,
    holdsNoAccount: () => undefined,
  },
}))
const started = async () => {
  vi.resetModules()
  const { Draft } = await import('../src/api')
  return (key: string) => new Draft(key)
}
const afterTheEnd = async (key: string, expected: string) => {
  const again = await started()
  await vi.waitFor(() => expect([again(key).value, again('last').value]).toEqual([expected, 'last']))
}
const allKept = (draft: Awaited<ReturnType<typeof started>>) => (draft('last').value = 'last')
const onDisk = () =>
  new Promise<unknown[]>((resolve) => {
    const opened = indexedDB.open('orden-owed')
    opened.onsuccess = () => {
      const rows = opened.result.transaction('owed').objectStore('owed').getAll()
      rows.onsuccess = () => {
        opened.result.close()
        resolve(rows.result.map((one: { by: string[] }) => one.by[1]))
      }
    }
  })
let people = 0
beforeEach(() => {
  world.who = `person ${String(people++)}`
})
describe('words typed but not handed over', () => {
  test('are there again in their own field after the app ended (lxorb/orden-issues#3048)', async () => {
    const draft = await started()
    const report = draft('feedback')
    for (const words of ['T', 'Ta', 'Tabs']) report.value = words
    allKept(draft)
    expect(report.value).toBe('Tabs')
    await afterTheEnd('feedback', 'Tabs')
    await afterTheEnd('quick', '')
  })
  test('are gone once handed over, in another window too', async () => {
    const draft = await started()
    draft('feedback').value = 'Tabs'
    allKept(draft)
    await afterTheEnd('feedback', 'Tabs')
    const other = await started()
    await vi.waitFor(() => expect(other('feedback').value).toBe('Tabs'))
    draft('feedback').value = ''
    await afterTheEnd('feedback', '')
    await vi.waitFor(() => expect(other('feedback').value).toBe(''))
  })
  test('belong to the account they were typed in', async () => {
    const ann = world.who
    const draft = await started()
    const report = draft('feedback')
    report.value = 'Tabs'
    allKept(draft)
    world.who = 'bo'
    expect(report.value).toBe('')
    report.value = 'Panes'
    allKept(draft)
    await afterTheEnd('feedback', 'Panes')
    world.who = ann
    expect(report.value).toBe('Tabs')
    await afterTheEnd('feedback', 'Tabs')
  })
  test('go with an account that was deleted, and stay for one that signed out', async () => {
    const ann = world.who
    const draft = await started()
    draft('feedback').value = 'Tabs'
    allKept(draft)
    await afterTheEnd('feedback', 'Tabs')
    world.who = null
    await started()
    world.who = ann
    await afterTheEnd('feedback', 'Tabs')
    Object.assign(world, { who: null, gone: ann })
    await started()
    await vi.waitFor(async () => expect(await onDisk()).not.toContain(ann))
  })
  test('of nobody signed in are kept too', async () => {
    world.who = null
    const draft = await started()
    draft('feedback').value = 'Tabs'
    allKept(draft)
    await afterTheEnd('feedback', 'Tabs')
    await started()
    await afterTheEnd('feedback', 'Tabs')
  })
  test('typed before the kept ones could be read come after them, and neither is lost', async () => {
    const before = await started()
    before('feedback').value = 'Kept'
    allKept(before)
    await afterTheEnd('feedback', 'Kept')
    const away = vi.spyOn(IDBObjectStore.prototype, 'index').mockImplementation(() => {
      throw new Error('the disk is away')
    })
    const draft = await started()
    draft('feedback').value = 'New'
    await vi.waitFor(() => expect(away).toHaveBeenCalled())
    away.mockRestore()
    draft('feedback').value = 'Newer'
    await vi.waitFor(() => expect(draft('feedback').value).toBe('Kept\nNewer'))
    await afterTheEnd('feedback', 'Kept\nNewer')
  })
  test('of the hundred newest fields are held, and older ones let go', async () => {
    const draft = await started()
    for (let at = 0; at < 102; at++) draft(`f${String(at)}`).value = 'x'
    allKept(draft)
    await afterTheEnd('f2', '')
    await afterTheEnd('f3', 'x')
  })
})
