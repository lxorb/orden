import { beforeEach, expect, onTestFinished, test, vi } from 'vitest'
import { Disk } from '../../../../test/disk'
import { panesOf, type Session } from '../../session/src/api'
import { settle } from '../../../../test/effects/settle'
import { endLife, firstStart, nothingKept } from '../../../../test/window-lives'

const disk = new Disk()
const held = { full: false }
async function invoke(command: string, args?: Record<string, unknown>) {
  if (held.full && command === 'write_note') throw new Error('No space left on device (os error 28)')
  if (command === 'list_spaces') return [{ name: 'One', path: '/spaces/One' }]
  return disk.invoke(command, args)
}
Object.assign(window, {
  __TAURI_INTERNALS__: { invoke },
  __TAURI_OS_PLUGIN_INTERNALS__: { platform: 'android' },
})
vi.stubGlobal('BroadcastChannel', undefined)
let { acrossStarting, essentials, workspace } = await import('./api')
const ROOT = '/spaces/One'
const A = `${ROOT}/a.md`
const B = `${ROOT}/b.md`
async function start() {
  await vi.dynamicImportSettled()
  vi.resetModules()
  ;({ acrossStarting, essentials, workspace } = await import('./api'))
  await (await acrossStarting()).startAcross()
}
async function startAgain(meanwhile: () => unknown = () => undefined) {
  workspace.persist()
  await endLife(workspace)
  meanwhile()
  await start()
  await workspace.restore()
}
beforeEach(async () => {
  await endLife(workspace)
  held.full = false
  nothingKept()
  disk.reset()
  disk.folders.add(ROOT)
  disk.files.set(A, '# a\n').set(B, '# b\n')
  await start()
  await firstStart(workspace)
  workspace.changeSpaces(() => [{ id: 'one', name: 'One', root: ROOT }])
  workspace.activeSpaceId = 'one'
  workspace.bookmarks.put(ROOT, [{ kind: 'note', path: 'b.md', text: '' }])
  await workspace.loadTree()
})
const openEssential = async (path: string) => (await essentials()).openEssential(path)
const open = () => workspace.tabs.map(({ path, essential }) => ({ path, essential }))

test('words the disk refused in a note opened from Essentials are there after a restart', async () => {
  await workspace.open(A)
  await openEssential(B)
  held.full = true
  workspace.active!.note.replace('# b\nTYPED WORDS\n')
  await workspace.writesSettled()
  expect(disk.files.get(B)).toBe('# b\n')
  await startAgain()
  expect(workspace.active?.path).toBe(B)
  expect(workspace.active?.note.text).toBe('# b\nTYPED WORDS\n')
})
test('every open tab comes back as what it was, with the same one in front', async () => {
  await workspace.open(A)
  await workspace.open(B)
  await openEssential(B)
  const was = open()
  expect(was).toContainEqual({ path: B, essential: B })
  expect(was).toContainEqual({ path: B, essential: null })
  await startAgain()
  expect(open()).toEqual(was)
  expect(workspace.active?.essential).toBe(B)
})
test('a tab whose Essential was taken away meanwhile comes back in the strip', async () => {
  await openEssential(B)
  await startAgain(() => workspace.bookmarks.put(ROOT, []))
  expect(open()).toEqual([{ path: B, essential: null }])
})
test('words of an Essential whose file is gone come back as a draft in the strip', async () => {
  await openEssential(B)
  held.full = true
  workspace.active!.note.replace('# b\nTYPED WORDS\n')
  await workspace.writesSettled()
  await startAgain(() => {
    held.full = false
    disk.files.delete(B)
  })
  expect(open()).toEqual([{ path: null, essential: null }])
  expect(workspace.tabs[0]?.note.text).toBe('# b\nTYPED WORDS\n')
})
test('an Essential taken into the strip is written down as a tab of the strip', async () => {
  const written = () => localStorage.getItem('orden:workspace')
  await openEssential(B)
  await vi.waitFor(() => expect(written()).toContain('"essential"'), { timeout: 5000 })
  await (await essentials()).keepAsTab(B)
  await vi.waitFor(() => expect(written()).not.toContain('"essential"'), { timeout: 5000 })
}, 15_000)
test('a closed Essential reopens as itself', async () => {
  await workspace.open(A)
  await openEssential(B)
  workspace.close(workspace.active!.id)
  await workspace.reopenClosed()
  expect(workspace.active).toMatchObject({ path: B, essential: B })
})
test('a tab is written down when it opens, comes to the front or closes, and no timer has to run for it (lxorb/orden-issues#3124)', async () => {
  const written = async () => {
    await settle()
    const { layout } = JSON.parse(localStorage.getItem('orden:workspace') ?? '{}') as Session
    const { tabs = [], active } = layout ? (panesOf(layout.frame)[0] ?? {}) : {}
    return { tabs: tabs.map(({ path }) => path), active }
  }
  await vi.waitFor(() => expect(workspace.restored).toBe(true))
  vi.useFakeTimers()
  onTestFinished(() => void vi.useRealTimers())
  await workspace.open(A)
  expect(await written()).toEqual({ tabs: [A], active: 0 })
  await workspace.open(B)
  expect(await written()).toEqual({ tabs: [A, B], active: 1 })
  workspace.activate(workspace.tabs[0]!.id)
  expect(await written()).toEqual({ tabs: [A, B], active: 0 })
  workspace.close(workspace.tabs[1]!.id)
  expect(await written()).toEqual({ tabs: [A], active: 0 })
})
