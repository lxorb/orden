import { IDBFactory } from 'fake-indexeddb'
import 'fake-indexeddb/auto'
import { beforeEach, expect, test, vi } from 'vitest'
import { Disk, memoryStorage } from '../../../../test/disk'
import { fakeLocks } from '../../../../test/fake-locks'
import { endLife, firstStart, onlyNames } from '../../../../test/window-lives'

const disk = new Disk()
const held = {
  silent: null as string | null,
  meanwhile: null as (() => Promise<unknown>) | null,
  asking: null as Promise<unknown> | null,
  writing: null as Promise<unknown> | null,
  answered: null as ((command: string) => void) | null,
}
async function invoke(command: string, args?: Record<string, unknown>) {
  const at = Object.values(args ?? {}).filter((one) => typeof one === 'string')
  if (command !== 'file_stamp' && held.silent !== null && at.some((one) => one.startsWith(held.silent!)))
    throw new Error('Input/output error (os error 5)')
  if (command === 'look_note' && held.meanwhile !== null) {
    const read = await disk.invoke(command, args)
    const meanwhile = held.meanwhile
    held.meanwhile = null
    await meanwhile()
    return read
  }
  if (command === 'root_identity') await held.asking
  if (command === 'write_note') await held.writing
  if (command === 'root_identity' && args?.path === '/spaces/Two') return 'two'
  if (command === 'list_spaces')
    return ['One', 'Two'].map((name) => ({ name, path: `/spaces/${name}` })).filter((one) => disk.folders.has(one.path))
  const said = await disk.invoke(command, args)
  held.answered?.(command)
  return said
}
Object.assign(window, {
  __TAURI_INTERNALS__: { invoke, transformCallback: () => 0 },
  __TAURI_OS_PLUGIN_INTERNALS__: { platform: 'android' },
})
vi.stubGlobal('localStorage', memoryStorage(undefined, 5_000_000))
vi.stubGlobal('BroadcastChannel', undefined)
const { UNTOLD_ROOT } = await import('../../platform/src/api')
let { acrossStarting, outsideHearing, workspace } = await import('./api')
const readers = async () => ({
  export: await import('../../export/src/api'),
  sidebar: await (await import('../../ai-chat/src/api')).sidebarParts(),
  acts: await (await import('../../automation/src/api')).automationActs(),
})
await readers()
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
  held.writing = null
  disk.drive = 'disk'
  disk.files.delete(ROOT)
  disk.folders.add(ROOT)
  for (const [path, words] of Object.entries(FILES)) disk.files.set(path, words)
}
function anotherFolder(...left: string[]) {
  disk.drive = 'mount point'
  for (const path of [...disk.files.keys()]) {
    if (path.startsWith(`${ROOT}/`) && !left.includes(path)) disk.files.delete(path)
  }
}
const AWAY = {
  'an empty folder is in its place': () => anotherFolder(),
  'its disk refuses every read': () => (held.silent = ROOT),
  'its folder is not there': () => {
    disk.folders.delete(ROOT)
    for (const path of Object.keys(FILES)) disk.files.delete(path)
  },
  'its space is not opened yet, a file being its root': () => {
    AWAY['its folder is not there']()
    disk.files.set(ROOT, '')
  },
}
async function start() {
  await vi.dynamicImportSettled()
  vi.resetModules()
  ;({ acrossStarting, outsideHearing, workspace } = await import('./api'))
  await (await acrossStarting()).startAcross()
}
const seen = (path: string) =>
  vi.waitFor(() => expect(workspace.opened.at(path)?.seenIn).toBe(disk.drive || UNTOLD_ROOT))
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
  vi.stubGlobal('indexedDB', new IDBFactory())
  disk.reset()
  putBack()
  disk.folders.add(TWO)
  await start()
  await firstStart(workspace)
  workspace.changeSpaces(() => [
    { id: 'one', name: 'One', root: ROOT },
    { id: 'two', name: 'Two', root: TWO },
  ])
  workspace.activeSpaceId = 'one'
  await workspace.loadTree()
})
async function startAway(...paths: string[]) {
  for (const path of paths) await workspace.openEntry(path)
  for (const path of paths) await seen(path)
  await startAgain(() => (held.silent = ROOT))
}
async function backAgain() {
  putBack()
  await workspace.lookAgain()
  await vi.waitFor(() => expect(waiting()).toBe(0))
}
const exported = async () => (await readers()).export.openTarget().source
const inFront = async () => (await readers()).sidebar.noteInFront(ROOT)
const mayEdit = async () => (await import('../../page-lock/src/api')).pageLock.editable(workspace.active?.note)
async function givesNothing() {
  const { setProperty } = (await readers()).acts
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
  expect(workspace.tabs.map((one) => one.note.text)).toEqual([A, C, PLAN, B].map((path) => FILES[path]))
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
  await vi.waitFor(() => expect(workspace.documentAt(A)?.text).toBe(FILES[A]))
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
  expect(tab.note.text).toBe(FILES[A])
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
  expect(workspace.active?.note.text).toBe(FILES[PLAN])
})
test('a waiting tab whose file was renamed is not closed for want of the old name, and fills in under the new one', async () => {
  await startAway(A)
  putBack()
  const to = `${ROOT}/renamed.md`
  disk.files.set(to, FILES[A]!)
  disk.files.delete(A)
  held.meanwhile = () => {
    workspace.opened.follow({ op: 'moved', from: A, to, kind: 'file', root: ROOT, into: ROOT }, () => undefined)
    return Promise.resolve()
  }
  await workspace.arrived(A)
  expect(waiting()).toBe(0)
  expect(workspace.active).toMatchObject({ path: to, kind: 'note' })
  expect(workspace.active?.note.text).toBe(FILES[A])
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
  expect(workspace.active?.note.text).toBe(FILES[A])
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
  expect(workspace.active?.note.text).toBe('# a\nof the other window\n')
})
test('a file outside every space is never taken for a deleted one, and its tab and its unwritten words outlast starts', async () => {
  disk.files.set(OUTSIDE, '# x\n')
  await workspace.open(OUTSIDE)
  await startAgain(() => disk.files.delete(OUTSIDE))
  expect(workspace.active).toMatchObject({ path: OUTSIDE, coming: true })
  disk.files.set(OUTSIDE, '# x\n')
  await workspace.arrived()
  disk.files.delete(OUTSIDE)
  workspace.active!.note.replace('# x\nTYPED WORDS\n')
  await workspace.writesSettled()
  await startAgain()
  await startAgain()
  expect(workspace.active).toMatchObject({ path: OUTSIDE, dirty: true })
  expect(workspace.active?.note.text).toBe('# x\nTYPED WORDS\n')
})
test('words typed after a tab filled in outlast a second look', async () => {
  await startAway(A)
  putBack()
  const looks = [workspace.arrived(), workspace.arrived()]
  await looks[0]
  workspace.active!.note.replace('# a\nTYPED WORDS\n')
  await looks[1]
  expect(workspace.active?.note.text).toBe('# a\nTYPED WORDS\n')
})
test('unsaved words for the file of a waiting tab come in as a note of their own', async () => {
  await workspace.open(A)
  workspace.persist()
  const kept = localStorage.getItem('orden:workspace')!
  held.silent = ROOT
  workspace.active!.note.replace('# a\nTYPED WORDS\n')
  const layout = workspace.layout()
  await startAgain(() => {
    localStorage.setItem('orden:workspace', kept)
    vi.stubGlobal('indexedDB', new IDBFactory())
  })
  expect(waiting()).toBe(1)
  await workspace.applyLayout(layout)
  expect(workspace.tabs.filter((one) => one.note.text === '# a\nTYPED WORDS\n')).toHaveLength(1)
  putBack()
  await workspace.arrived()
  expect(workspace.tabs.filter((one) => one.note.text === '# a\nTYPED WORDS\n')).toHaveLength(1)
  expect(disk.files.get(A)).toBe(FILES[A])
})
test('a window that gets the focus looks for the folder again', async () => {
  await startAway(A)
  const { hearOutside } = await outsideHearing()
  hearOutside()
  putBack()
  window.dispatchEvent(new Event('focus'))
  await vi.waitFor(() => expect(workspace.documentAt(A)?.text).toBe(FILES[A]))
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
  expect(workspace.active?.note.text).toBe('# a\nTYPED WORDS\n')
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
test('a tab opened where the drive should be does not take the others for deleted', async () => {
  const MADE = `${ROOT}/made.md`
  await workspace.open(A)
  await workspace.open(B)
  await seen(A)
  await seen(B)
  await startAgain(() => anotherFolder())
  disk.files.set(MADE, 'made\n')
  await workspace.open(MADE)
  await seen(MADE)
  await startAgain()
  expect(open().map((one) => one.path)).toEqual([A, B, MADE])
  await startAgain(putBack)
  disk.files.delete(MADE)
  await startAgain()
  expect(open().map((one) => one.path)).toEqual([A, B, MADE])
  expect(waiting()).toBe(1)
})
test('a tab whose file an older copy of the space lacks stays, and goes once deleted from its own folder', async () => {
  await workspace.open(A)
  await workspace.open(B)
  await seen(A)
  await startAgain(() => anotherFolder(B))
  expect(open().map((one) => one.path)).toEqual([A, B])
  expect(waiting()).toBe(1)
  await startAgain(() => {
    putBack()
    disk.files.delete(A)
  })
  expect(open().map((one) => one.path)).toEqual([B])
})
test('closed tabs, tabs of another space, a split and open folders outlast an empty folder in place of the space', async () => {
  const INNER = `${ROOT}/Inner`
  const ESSENTIAL = `${INNER}/d.md`
  disk.files.set(ESSENTIAL, 'd\n')
  await workspace.loadTree()
  workspace.device.expand(INNER)
  workspace.bookmarks.put(ROOT, [{ kind: 'note', path: 'Inner/d.md', text: '' }])
  await workspace.open(A)
  await workspace.open(B)
  await workspace.open(C)
  await seen(C)
  workspace.close(workspace.active!.id)
  await workspace.open(ESSENTIAL)
  workspace.active!.essential = ESSENTIAL
  workspace.split('row')
  await workspace.open(B)
  const before = workspace.tabs.map(({ path, paneId, essential }) => ({ path, paneId, essential }))
  expect(new Set(before.map((one) => one.paneId)).size).toBe(2)
  await workspace.showSpace('two')
  await startAgain(() => anotherFolder())
  await vi.waitFor(() => expect(workspace.tabs).toHaveLength(before.length))
  await workspace.showSpace('one')
  expect(workspace.tabs.map(({ path, paneId, essential }) => ({ path, paneId, essential }))).toEqual(before)
  expect(workspace.device.isExpanded(INNER)).toBe(true)
  expect(workspace.recent).toContain(C)
  await workspace.reopenClosed()
  expect(workspace.active).toMatchObject({ path: C, coming: true })
})
test('news that a file went closes its tab only while its folder answers', async () => {
  const { heardChange } = await outsideHearing()
  await workspace.open(A)
  await workspace.open(B)
  AWAY['its folder is not there']()
  await heardChange({ kind: 'removed', path: A, dir: false, id: null })
  expect(open().map((one) => one.path)).toEqual([A, B])
  held.answered = (command) => {
    if (command === 'file_there') putBack()
  }
  await heardChange({ kind: 'removed', path: A, dir: false, id: null })
  held.answered = null
  expect(open().map((one) => one.path)).toEqual([A, B])
  putBack()
  disk.files.delete(A)
  await heardChange({ kind: 'removed', path: A, dir: false, id: null })
  expect(open().map((one) => one.path)).toEqual([B])
})
test('news of a file missing from another folder in the place of its own closes nothing', async () => {
  const { heardChange } = await outsideHearing()
  for (const path of [A, B]) await workspace.open(path)
  for (const path of [A, B]) await seen(path)
  anotherFolder()
  for (const path of [A, B]) await heardChange({ kind: 'removed', path, dir: false, id: null })
  expect(open().map((one) => one.path)).toEqual([A, B])
})
test('a tab goes when its folder answers that the file is gone', async () => {
  await workspace.open(A)
  await workspace.open(B)
  await seen(A)
  await startAgain(() => disk.files.delete(A))
  expect(open().map((one) => one.path)).toEqual([B])
})
const NOT_TOLD = {
  'an empty folder is in place of the space': () => anotherFolder(),
  'the folder cannot be told from another': (path: string) => disk.files.delete(path),
}
test.each(Object.entries(NOT_TOLD).map(([what, goes], at) => [what, [A, PLAN][at]!, goes] as const))(
  'a text of any length typed while %s outlasts starts (%s)',
  async (what, path, goes) => {
    if (what === 'the folder cannot be told from another') disk.drive = ''
    await workspace.openEntry(path)
    await seen(path)
    goes(path)
    const long = `{"nodes":[{"id":"a","type":"text","text":"${'x'.repeat(5_000_000)}"}],"edges":[]}`
    workspace.active!.note.replace(long)
    await workspace.writesSettled()
    for (let starts = 0; starts < 2; starts += 1) {
      await startAgain()
      expect(workspace.active).toMatchObject({ path, dirty: true })
      expect(workspace.active!.note.text === long).toBe(true)
    }
  },
)
test('a very long text whose write never answers outlasts a start, and so does its tab once closed', async () => {
  await workspace.openEntry(A)
  await seen(A)
  let answer: () => void = () => undefined
  held.writing = new Promise<void>((go) => (answer = go))
  const long = `# a\n${'x'.repeat(5_000_000)}\n`
  workspace.active!.note.replace(long)
  const again = async () => {
    workspace.persist()
    vi.spyOn(workspace, 'persist').mockReturnValue(undefined)
    await workspace.persisted
    await onlyNames()
    await start()
    await workspace.restore()
  }
  await again()
  expect(workspace.active!.note.text === long).toBe(true)
  workspace.close(workspace.active!.id)
  await again()
  expect(workspace.tabs).toEqual([])
  await workspace.reopenClosed()
  expect(workspace.active!.note.text === long).toBe(true)
  answer()
})
test('a note moved or saved into another space is known by the folder it is in now', async () => {
  await workspace.open(A)
  await workspace.open(B)
  await seen(B)
  await workspace.move(A, TWO)
  const moved = workspace.opened.at(`${TWO}/a.md`)!
  await vi.waitFor(() => expect(moved.seenIn).toBe('two'))
  const tab = workspace.tabs.find((one) => one.path === B)!
  let answer: (value?: unknown) => void = () => undefined
  held.asking = new Promise((go) => (answer = go))
  tab.note.path = B
  workspace.keepAsDraft(tab.note)
  answer()
  held.asking = null
  await vi.dynamicImportSettled()
  expect(tab.note.seenIn).toBeNull()
  await workspace.save(tab, TWO, 'new.md')
  expect(tab.path).toBe(`${TWO}/new.md`)
  await vi.waitFor(() => expect(tab.note.seenIn).toBe('two'))
  expect(await workspace.goneFrom('two', tab.path!)).toBeNull()
  disk.files.delete(tab.path!)
  expect(await workspace.goneFrom('disk', tab.path!)).toBeNull()
  expect(await workspace.goneFrom(tab.note.seenIn, tab.path!)).not.toBeNull()
})
test('a space renamed in another window leaves its notes known by their folder', async () => {
  await workspace.open(A)
  await seen(A)
  const to = '/spaces/New'
  workspace.opened.follow({ op: 'moved', from: ROOT, to, kind: 'space', root: ROOT, into: to }, () => undefined)
  expect(workspace.active?.note).toMatchObject({ path: `${to}/a.md`, seenIn: 'disk' })
})
test('stepping back to a note whose folder does not answer keeps the way back', async () => {
  await workspace.open(A, { preview: true })
  await workspace.open(B, { preview: true })
  const tab = workspace.active!
  expect(tab.trail).toEqual([A, B])
  held.silent = ROOT
  await workspace.walk(0)
  expect(tab).toMatchObject({ path: B, coming: false, trail: [A, B], at: 1 })
  putBack()
  await workspace.walk(0)
  expect(tab).toMatchObject({ path: A, trail: [A, B], at: 0 })
  expect(tab.note.text).toBe(FILES[A])
  await seen(A)
  disk.files.delete(B)
  await workspace.walk(1)
  expect(tab.trail).toEqual([A])
})
