import { beforeEach, expect, test, vi } from 'vitest'
import { Disk, memoryStorage } from '../../../../test/disk'
import { fakeLocks } from '../../../../test/fake-locks'
import { endLife, firstStart } from '../../../../test/window-lives'

const disk = new Disk()
const held = { silent: null as string | null, meanwhile: null as (() => Promise<unknown>) | null }
async function invoke(command: string, args?: Record<string, unknown>) {
  const at = Object.values(args ?? {}).filter((one) => typeof one === 'string')
  if (command !== 'file_stamp' && held.silent !== null && at.some((one) => one.startsWith(held.silent!)))
    throw new Error('Input/output error (os error 5)')
  if (command === 'file_there' && args?.path === '/elsewhere') throw new Error('outside the notes folder')
  if (command === 'look_note' && held.meanwhile !== null) {
    const read = await disk.invoke(command, args)
    const meanwhile = held.meanwhile
    held.meanwhile = null
    await meanwhile()
    return read
  }
  if (command === 'list_spaces')
    return ['One', 'Two'].map((name) => ({ name, path: `/spaces/${name}` })).filter((one) => disk.folders.has(one.path))
  return disk.invoke(command, args)
}
Object.assign(window, {
  __TAURI_INTERNALS__: { invoke, transformCallback: () => 0 },
  __TAURI_OS_PLUGIN_INTERNALS__: { platform: 'android' },
})
vi.stubGlobal('localStorage', memoryStorage())
vi.stubGlobal('BroadcastChannel', undefined)
let { acrossStarting, outsideHearing, workspace } = await import('./api')
const ROOT = '/spaces/One'
const TWO = '/spaces/Two'
const A = `${ROOT}/a.md`
const B = `${ROOT}/b.md`
const C = `${ROOT}/c.md`
const OUTSIDE = '/elsewhere/x.md'
const PLAN = `${ROOT}/plan.canvas`
const FILES: Record<string, string> = {
  [A]: '# a\nfirst\n',
  [B]: '# b\nsecond\n',
  [C]: '',
  [PLAN]: '{"nodes":[],"edges":[]}',
}
function putBack() {
  held.silent = null
  disk.folders.add(ROOT)
  for (const [path, words] of Object.entries(FILES)) disk.files.set(path, words)
}
const AWAY = {
  'its disk refuses every read': () => (held.silent = ROOT),
  'its folder is not there': () => {
    disk.folders.delete(ROOT)
    for (const path of Object.keys(FILES)) disk.files.delete(path)
  },
}
async function start() {
  await vi.dynamicImportSettled()
  vi.resetModules()
  ;({ acrossStarting, outsideHearing, workspace } = await import('./api'))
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
  localStorage.clear()
  disk.reset()
  putBack()
  disk.folders.add(TWO)
  await start()
  await firstStart(workspace)
  workspace.spaces = [
    { id: 'one', name: 'One', root: ROOT },
    { id: 'two', name: 'Two', root: TWO },
  ]
  workspace.activeSpaceId = 'one'
  await workspace.loadTree()
})
async function startAway(...paths: string[]) {
  for (const path of paths) await workspace.openEntry(path)
  await startAgain(() => (held.silent = ROOT))
}
async function backAgain() {
  putBack()
  await workspace.lookAgain()
  await vi.waitFor(() => expect(waiting()).toBe(0))
}
const exported = async () => (await import('../../export/src/api')).openTarget().source
const inFront = async () => (await (await import('../../ai-chat/src/api')).sidebarParts()).noteInFront(ROOT)
const mayEdit = async () => (await import('../../page-lock/src/api')).pageLock.editable(workspace.active?.note)
async function givesNothing() {
  const { setProperty } = await (await import('../../automation/src/api')).automationActs()
  expect(workspace.active).toMatchObject({ kind: 'waiting', coming: true })
  await expect(exported()).rejects.toThrow('Protected')
  expect(await inFront()).toBeNull()
  expect(await workspace.glance(workspace.active!.path!)).toBeNull()
  await expect(setProperty({ key: 'status', value: 'done' })).rejects.toThrow('no note is open')
}
const open = () => workspace.tabs.map(({ path, note, cursor }) => ({ path, kind: note.wants, cursor: cursor ?? 0 }))
const waiting = () => workspace.tabs.filter((one) => one.coming).length

test.each(Object.entries(AWAY))('tabs outlast starts while %s, and fill in once it answers', async (_, goAway) => {
  for (const path of [A, C, PLAN, B]) await workspace.openEntry(path)
  workspace.active!.cursor = 4
  const was = open()
  expect(was.map((one) => one.path)).toEqual([A, C, PLAN, B])
  await startAgain(goAway)
  await startAgain()
  expect(open()).toEqual(was)
  expect(workspace.active?.path).toBe(B)
  expect(waiting()).toBe(4)
  await backAgain()
  expect(workspace.tabs.map((one) => one.note.latest)).toEqual([A, C, PLAN, B].map((path) => FILES[path]))
  expect(workspace.tabs.some((one) => one.dirty)).toBe(false)
  await startAgain()
  expect(open()).toEqual(was)
})
test('a note whose folder does not answer gives nobody empty words for its file', async () => {
  await startAway(A)
  expect(workspace.tabs).toHaveLength(1)
  expect(workspace.documents).toEqual([])
  expect(workspace.openNotes).toEqual([])
  expect(workspace.documentAt(A)).toBeNull()
  expect(workspace.worthKeeping).toEqual([])
  expect(workspace.opened.paths).toEqual(new Set([A]))
  expect(workspace.active?.note.onDisk).toBeNull()
  await givesNothing()
  putBack()
  await workspace.loadTree()
  await vi.waitFor(() => expect(workspace.documentAt(A)?.latest).toBe(FILES[A]))
  expect(workspace.openNotes).toHaveLength(1)
  expect(await exported()).toBe(FILES[A])
})
test('a note sync has yet to fetch gives nobody empty words either', async () => {
  const { arriving } = await import('../../accounts/src/api')
  disk.files.delete(A)
  arriving.listing([A])
  await workspace.open(A)
  expect(workspace.documents).toEqual([])
  await givesNothing()
  await workspace.arrived()
  expect(workspace.active).toMatchObject({ path: A, coming: true })
  putBack()
  await workspace.arrived(A)
  expect((await inFront())?.text).toBe(FILES[A])
})
test('a drawing that does not read stays a waiting tab once the windows talk to each other', async () => {
  await workspace.openEntry(PLAN)
  const broken = '{"nodes":[{"id":"a","type":"text","text":"precious"}],"edges":[],}'
  await startAgain(() => disk.files.set(PLAN, broken))
  const across = await (await acrossStarting()).startAcross()
  await across.heardSoFar()
  await across.wroteHere(PLAN)
  expect(workspace.active).toMatchObject({ path: PLAN, coming: true, kind: 'waiting' })
  await workspace.writesSettled()
  expect(disk.files.get(PLAN)).toBe(broken)
})
test('a waiting tab takes no edit and no old version, and its file is what it fills in with', async () => {
  await startAway(A)
  const tab = workspace.active!
  expect(await mayEdit()).toBe(false)
  await workspace.restoreVersion('# a\nOLD VERSION\n', tab)
  await workspace.writesSettled()
  await backAgain()
  await workspace.writesSettled()
  expect(tab).toMatchObject({ path: A, dirty: false })
  expect(tab.note.latest).toBe(FILES[A])
  expect(await mayEdit()).toBe(true)
  expect(disk.files.get(A)).toBe(FILES[A])
})
test('a waiting drawing renamed to a notebook still waits', async () => {
  await startAway(PLAN)
  const to = `${ROOT}/plan.pages`
  workspace.opened.follow({ op: 'moved', from: PLAN, to, kind: 'file', root: ROOT, into: ROOT }, () => undefined)
  expect(workspace.active).toMatchObject({ path: to, coming: true })
  expect(workspace.active?.note.wants).toBe('pages')
  disk.files.set(to, FILES[PLAN]!)
  await backAgain()
  expect(workspace.active).toMatchObject({ path: to, kind: 'pages' })
  expect(workspace.active?.note.latest).toBe(FILES[PLAN])
})
test('a tab whose file went while its folder was away goes once the folder is back', async () => {
  await startAway(A, B)
  putBack()
  disk.files.delete(A)
  await workspace.lookAgain()
  await vi.waitFor(() => expect(waiting()).toBe(0))
  expect(open().map((one) => one.path)).toEqual([B])
})
test('words put into a waiting tab never reach its file, not even over a start', async () => {
  await startAway(A)
  workspace.active!.note.replace('# a\nNOT OF THE FILE\n')
  expect(workspace.active?.dirty).toBe(false)
  await startAgain()
  expect(workspace.active).toMatchObject({ path: A, coming: true })
  await backAgain()
  await workspace.writesSettled()
  expect(workspace.active?.note.latest).toBe(FILES[A])
  expect(disk.files.get(A)).toBe(FILES[A])
})
test('a tab fills in with what is in its file when another window took its turn at it', async () => {
  await startAway(A)
  putBack()
  const locks = fakeLocks()
  Object.defineProperty(navigator, 'locks', { configurable: true, value: locks })
  held.meanwhile = async () => {
    const turn = (await locks.query()).held?.find((one) => one.name?.startsWith('orden:file:'))?.name
    await locks.request(turn!, { steal: true }, () => disk.files.set(A, '# a\nof the other window\n'))
  }
  await workspace.arrived(A)
  Reflect.deleteProperty(navigator, 'locks')
  expect(workspace.active?.note.latest).toBe('# a\nof the other window\n')
})
test('a file outside every space that was deleted leaves its unwritten words as a draft', async () => {
  disk.files.set(OUTSIDE, '# x\n')
  await workspace.open(OUTSIDE)
  disk.files.delete(OUTSIDE)
  workspace.active!.note.replace('# x\nTYPED WORDS\n')
  await workspace.writesSettled()
  await vi.waitFor(() => expect(workspace.active?.path).toBeNull())
  await startAgain()
  expect(workspace.active).toMatchObject({ path: null, dirty: true })
  expect(workspace.active?.note.latest).toBe('# x\nTYPED WORDS\n')
})
test('a file outside every space that is gone at a start keeps only unwritten words', async () => {
  disk.files.set(OUTSIDE, '# x\n')
  await workspace.open(OUTSIDE)
  await startAgain(() => disk.files.delete(OUTSIDE))
  expect(open()).toEqual([])
  disk.files.set(OUTSIDE, '# x\n')
  await workspace.open(OUTSIDE)
  held.silent = OUTSIDE
  workspace.active!.note.replace('# x\nTYPED WORDS\n')
  await workspace.writesSettled()
  await startAgain(() => {
    held.silent = null
    disk.files.delete(OUTSIDE)
  })
  await workspace.writesSettled()
  expect(workspace.active).toMatchObject({ path: null, dirty: true })
  expect(workspace.active?.note.latest).toBe('# x\nTYPED WORDS\n')
})
test('words typed after a tab filled in outlast a second look', async () => {
  await startAway(A)
  putBack()
  const looks = [workspace.arrived(), workspace.arrived()]
  await looks[0]
  workspace.active!.note.replace('# a\nTYPED WORDS\n')
  await looks[1]
  expect(workspace.active?.note.latest).toBe('# a\nTYPED WORDS\n')
})
test('unsaved words for the file of a waiting tab come in as a note of their own', async () => {
  await workspace.open(A)
  workspace.persist()
  const kept = localStorage.getItem('orden:workspace')!
  held.silent = ROOT
  workspace.active!.note.replace('# a\nTYPED WORDS\n')
  const layout = workspace.layout()
  await startAgain(() => localStorage.setItem('orden:workspace', kept))
  expect(waiting()).toBe(1)
  await workspace.applyLayout(layout)
  expect(workspace.tabs.filter((one) => one.note.latest === '# a\nTYPED WORDS\n')).toHaveLength(1)
  putBack()
  await workspace.arrived()
  expect(workspace.tabs.filter((one) => one.note.latest === '# a\nTYPED WORDS\n')).toHaveLength(1)
  expect(disk.files.get(A)).toBe(FILES[A])
})
test('a window that gets the focus looks for the folder again', async () => {
  await startAway(A)
  const { hearOutside } = await outsideHearing()
  hearOutside()
  putBack()
  window.dispatchEvent(new Event('focus'))
  await vi.waitFor(() => expect(workspace.documentAt(A)?.latest).toBe(FILES[A]))
})
test.each(Object.entries(AWAY))('words the disk had not taken keep their file while %s', async (_, goAway) => {
  await workspace.open(A)
  goAway()
  workspace.active!.note.replace('# a\nTYPED WORDS\n')
  await workspace.writesSettled()
  await startAgain()
  await workspace.writesSettled()
  await startAgain()
  expect(workspace.active).toMatchObject({ path: A, dirty: true })
  expect(workspace.active?.note.latest).toBe('# a\nTYPED WORDS\n')
  putBack()
  await workspace.loadSpaces()
  workspace.owedWords(workspace.active!.note)
  await workspace.writesSettled()
  expect(disk.files.get(A)).toBe('# a\nTYPED WORDS\n')
})
test('a tab closed in another space reopens while its folder does not answer', async () => {
  await workspace.open(A)
  workspace.close(workspace.active!.id)
  await workspace.showSpace('two')
  held.silent = ROOT
  await workspace.reopenClosed()
  expect(workspace.active).toMatchObject({ path: A, coming: true })
})
test('news that a file went closes its tab only while its folder answers', async () => {
  const { heardChange } = await outsideHearing()
  await workspace.open(A)
  await workspace.open(B)
  AWAY['its folder is not there']()
  await heardChange({ kind: 'removed', path: A, dir: false, id: null })
  expect(open().map((one) => one.path)).toEqual([A, B])
  putBack()
  disk.files.delete(A)
  await heardChange({ kind: 'removed', path: A, dir: false, id: null })
  expect(open().map((one) => one.path)).toEqual([B])
})
test('a tab goes when its folder answers that the file is gone', async () => {
  await workspace.open(A)
  await workspace.open(B)
  await startAgain(() => disk.files.delete(A))
  expect(open().map((one) => one.path)).toEqual([B])
})
test('stepping back to a note whose folder does not answer keeps the way back', async () => {
  await workspace.open(A, { preview: true })
  await workspace.open(B, { preview: true })
  const tab = workspace.active!
  expect(tab.trail).toEqual([A, B])
  held.silent = ROOT
  await workspace.walk(0)
  expect(tab.trail).toEqual([A, B])
  expect(tab).toMatchObject({ path: A, coming: true })
  await backAgain()
  expect(tab.note.latest).toBe(FILES[A])
  disk.files.delete(B)
  await workspace.walk(1)
  expect(tab.trail).toEqual([A])
})
