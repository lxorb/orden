import { disk, machine } from '../../../../test/machine'
import { withLook } from '../../../../test/look'
import '../../sync-ports'
import { expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/disk'

const refused = vi.hoisted(() => ({ times: 0, unsure: false }))
vi.mock('../../platform/src/tauri', (original) =>
  machine(original, {
    invoke: withLook((command: string, args?: Record<string, unknown>) => {
      if (command === 'write_note' && refused.times > 0) {
        refused.times -= 1
        return Promise.reject(new Error('no room'))
      }
      if (refused.unsure && ['file_there', 'file_stamp', 'path_exists'].includes(command)) {
        return Promise.reject(new Error('the disk would not say'))
      }
      return disk.invoke(command, args)
    }),
  }),
)
vi.stubGlobal('localStorage', memoryStorage())
const { workspace } = await import('./workspace.svelte')
const { startAcross } = await import('./across')
await startAcross()
const { newMirror, notePass } = await import('../../sync-mirror/src/api')
const { push } = await notePass()
const ROOT = '/spaces/One'
const PATH = `${ROOT}/a.md`
const NOBODY = new Set<string>()
async function opened(words: string) {
  await workspace.writesSettled()
  disk.reset()
  disk.folders.add(ROOT)
  disk.files.set(PATH, words)
  workspace.changeSpaces(() => [{ id: 'one', name: 'One', root: ROOT }])
  workspace.activeSpaceId = 'one'
  workspace.tabs = []
  await workspace.loadTree()
  await workspace.open(PATH)
  return workspace.tabs[0]!.note
}
function change(note: Awaited<ReturnType<typeof opened>>, words: string) {
  note.edited([{ from: 0, to: note.text.length, insert: words }], words)
}
function account() {
  const offers: string[] = []
  const told: string[] = []
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const asked = new Request(url, init)
    if (asked.method !== 'POST' || !asked.url.endsWith('/notes')) return Response.json({})
    const { content } = (await asked.json()) as { content: string }
    offers.push(content)
    return Response.json({ error: 'too big' }, { status: 413 })
  })
  const mirror = newMirror('one', ROOT)
  const pass = () => push(mirror, 'token', NOBODY, { refused: (path) => told.push(path) })
  return { offers, told, pass }
}
test('a refused note changed in place is offered again, with the words that went down', async () => {
  const note = await opened('a [[old]]\n')
  const { offers, told, pass } = account()
  await pass()
  await pass()
  expect(offers).toEqual(['a [[old]]\n'])
  expect(told).toEqual(['a.md'])
  disk.files.set(PATH, 'a [[old]]\nfrom a git pull\n')
  const after = 'a [[new]]\n'
  change(note, after)
  const written = await workspace.saveNow(note, PATH)
  expect(written).toEqual({ kind: 'written', words: 'a [[new]]\nfrom a git pull\n' })
  await pass()
  expect(offers).toEqual(['a [[old]]\n', 'a [[new]]\nfrom a git pull\n'])
})
test('a write that did not go down asks the account nothing new until it has', async () => {
  const note = await opened('a [[old]]\n')
  const { offers, pass } = account()
  await pass()
  const after = 'a [[new]]\n'
  change(note, after)
  refused.times = 1
  expect((await workspace.saveNow(note, PATH)).kind).toBe('deferred')
  expect(note.dirty).toBe(true)
  await pass()
  expect(offers).toEqual(['a [[old]]\n'])
  await workspace.writesSettled()
  await vi.waitFor(() => expect(disk.files.get(PATH)).toBe(after), { timeout: 5000 })
  await pass()
  expect(offers).toEqual(['a [[old]]\n', after])
})
test('a change nobody asked for says which open notes it did not reach on disk', async () => {
  const note = await opened('a\n')
  const { writeUnasked } = await import('./api')
  const adds = (words: string) => writeUnasked(workspace, [{ path: PATH, make: (now) => `${now}${words}` }])
  refused.times = 1
  expect(await adds('b\n')).toMatchObject({ written: 1, left: [], owed: [PATH] })
  expect([disk.files.get(PATH), note.dirty]).toEqual(['a\n', true])
  expect(await adds('c\n')).toMatchObject({ written: 1, left: [], owed: [] })
  expect(disk.files.get(PATH)).toBe('a\nb\nc\n')
})
test('a note asked for blank is not opened blank where the disk will not say whether one is there (lxorb/orden-issues#2240)', async () => {
  await opened('')
  disk.files.delete(PATH)
  workspace.tabs = []
  refused.unsure = true
  await workspace.open(`${ROOT}/b.md`, { blank: true })
  refused.unsure = false
  expect(workspace.tabs).toEqual([])
})
