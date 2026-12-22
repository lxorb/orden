import '../src/lib/sync-ports'
import { providePort } from '@orden/contracts'
import { beforeEach, expect, test, vi } from 'vitest'
import { withLook } from './look'
const { Disk, memoryStorage } = await import('./disk')
const disk = new Disk()
const ROOT = '/space'
const PLAN = `${ROOT}/Plan.md`
const WORDS = 'see [[Idea]]\n'
const refusing = { times: 0, opening: false, gate: false, held: [] as (string | null | undefined)[] }
providePort('backend.web', {
  invoke: withLook(async <T>(command: string, args?: Record<string, unknown>) => {
    if (command === 'read_note' && args?.path === PLAN && refusing.opening) {
      refusing.opening = false
      await workspace.open(PLAN)
    }
    if (command === 'write_note' && args?.path === PLAN && refusing.times > 0) {
      refusing.times -= 1
      refusing.held.push(workspace.documentAt(PLAN)?.onDisk)
      throw new Error('no room')
    }
    if (command === 'path_exists') return (disk.spelled(String(args?.path)) !== null) as T
    return disk.invoke(command, args) as Promise<T>
  }),
})
vi.stubGlobal('localStorage', memoryStorage())
const { workspace, acrossStarting } = await import('../src/lib/workspace/src/api')
await (await acrossStarting()).startAcross()
const { links } = await import('../src/lib/link-index/src/api')
await import('../src/lib/features')
const { startup } = await import('../src/lib/launch/src/api')
beforeEach(async () => {
  await workspace.writesSettled()
  refusing.times = 0
  refusing.opening = false
  refusing.held = []
  refusing.gate = false
  providePort('writes.gate', {
    refuses: (path) => (refusing.gate && path === PLAN ? 'read' : null),
    holdsSpaceAt: () => false,
  })
  disk.reset()
  disk.folders.add(ROOT)
  disk.files.set(PLAN, WORDS)
  disk.files.set(`${ROOT}/Idea.md`, '# Idea\n')
  workspace.changeSpaces(() => [{ id: 's', name: 'Notes', root: ROOT }])
  workspace.activeSpaceId = 's'
  workspace.tabs = []
  workspace.undone.stack = []
  await workspace.loadTree()
  void startup.shown()
  await links.build(ROOT)
  links.noteSaved(PLAN, WORDS)
  links.noteSaved(`${ROOT}/Idea.md`, '# Idea\n')
})
const AFTER = 'see [[Idea]] soon\n'
const note = () => workspace.documentAt(PLAN)
const seen = () => vi.waitFor(() => expect(note()?.seenIn).toBe('disk'))
test('a change whose write meets a full disk is kept, can be undone, and lands with the saver', async () => {
  await workspace.open(PLAN)
  refusing.times = 1
  expect(await workspace.writeNoteText(PLAN, WORDS, AFTER)).toBe(true)
  expect(workspace.undone.stack).toHaveLength(1)
  expect(disk.files.get(PLAN)).toBe(WORDS)
  await workspace.writesSettled()
  expect(disk.files.get(PLAN)).toBe(AFTER)
})
const ARRIVED = ' and theirs'
const arrive = () => note()?.live.arrived([{ from: WORDS.length - 1, to: WORDS.length - 1, insert: ARRIVED }])
test('a change the gate refuses stays in the note as the person’s unsaved change, and can be undone there', async () => {
  await workspace.open(PLAN)
  refusing.gate = true
  await workspace.writeNoteText(PLAN, WORDS, AFTER)
  expect(note()?.text).toBe(AFTER)
  expect(note()?.dirty).toBe(true)
  expect(note()?.holdsOwn).toBe(true)
  expect(workspace.undone.stack).toHaveLength(1)
  expect(disk.files.get(PLAN)).toBe(WORDS)
})
test('an undo the gate refuses is tried again by writing what it already put back, with what arrived since', async () => {
  await workspace.open(PLAN)
  expect(await workspace.writeNoteText(PLAN, WORDS, AFTER)).toBe(true)
  arrive()
  refusing.gate = true
  await workspace.undoFileAction()
  expect(workspace.undone.stack).toHaveLength(1)
  refusing.gate = false
  await workspace.undoFileAction()
  await workspace.writesSettled()
  const back = `see [[Idea]]${ARRIVED}\n`
  expect(note()?.text).toBe(back)
  expect(disk.files.get(PLAN)).toBe(back)
  expect(workspace.undone.stack).toEqual([])
})
test('the person’s change refused after an arrival is still theirs, and its undo writes what arrived', async () => {
  await workspace.open(PLAN)
  refusing.gate = true
  arrive()
  await workspace.writeNoteText(PLAN, `${WORDS.slice(0, -1)}${ARRIVED}\n`, `${AFTER.slice(0, -1)}${ARRIVED}\n`)
  expect(note()?.arrivedOnly(note()?.latest ?? '')).toBe(false)
  await workspace.writesSettled()
  expect(disk.files.get(PLAN)).toBe(WORDS)
  refusing.gate = false
  await workspace.undoFileAction()
  await workspace.writesSettled()
  expect(disk.files.get(PLAN)).toBe(`see [[Idea]]${ARRIVED}\n`)
})
test('a replace in an open note whose file went is not made, and leaves nothing to undo', async () => {
  await workspace.open(PLAN)
  await seen()
  disk.files.delete(PLAN)
  expect(await workspace.writeNoteText(PLAN, WORDS, AFTER)).toBe(false)
  expect(workspace.undone.stack).toEqual([])
})
test('an undo of a deletion the gate refuses is put back once, however often it is tried', async () => {
  await workspace.open(PLAN)
  expect(await workspace.writeNoteText(PLAN, WORDS, 'see\n')).toBe(true)
  refusing.gate = true
  await workspace.undoFileAction()
  refusing.gate = false
  await workspace.undoFileAction()
  await workspace.writesSettled()
  expect(note()?.text).toBe(WORDS)
  expect(disk.files.get(PLAN)).toBe(WORDS)
})
test('an undo the gate refused, whose note was closed without its words and opened again, is put back again', async () => {
  await workspace.open(PLAN)
  expect(await workspace.writeNoteText(PLAN, WORDS, AFTER)).toBe(true)
  refusing.gate = true
  await workspace.undoFileAction()
  workspace.close(workspace.tabs[0]?.id ?? '', false)
  await workspace.writesSettled()
  refusing.gate = false
  await workspace.open(PLAN)
  expect(note()?.text).toBe(AFTER)
  await workspace.undoFileAction()
  await workspace.writesSettled()
  expect(note()?.text).toBe(WORDS)
  expect(disk.files.get(PLAN)).toBe(WORDS)
})
async function refusedUndoReopened() {
  await workspace.open(PLAN)
  expect(await workspace.writeNoteText(PLAN, WORDS, 'see\n')).toBe(true)
  refusing.gate = true
  await workspace.undoFileAction()
  expect(note()?.text).toBe(WORDS)
  workspace.close(workspace.tabs[0]?.id ?? '')
  await workspace.reopenClosed()
  expect(note()?.text).toBe(WORDS)
}
test('an undo the gate refused, whose note was closed with its words and reopened, is not put back twice', async () => {
  await refusedUndoReopened()
  refusing.gate = false
  await workspace.undoFileAction()
  await workspace.writesSettled()
  expect(note()?.text).toBe(WORDS)
  expect(disk.files.get(PLAN)).toBe(WORDS)
  expect(workspace.undone.stack).toEqual([])
})
test('and words that arrived in the reopened note are kept, with the undo put back once', async () => {
  await refusedUndoReopened()
  arrive()
  refusing.gate = false
  await workspace.undoFileAction()
  await workspace.writesSettled()
  expect(note()?.text).toBe(`see [[Idea]]${ARRIVED}\n`)
  expect(disk.files.get(PLAN)).toBe(`see [[Idea]]${ARRIVED}\n`)
  expect(workspace.undone.stack).toEqual([])
})
test('a write that landed is written even when what follows it fails', async () => {
  await workspace.open(PLAN)
  vi.spyOn(links, 'noteSaved').mockImplementationOnce(() => {
    throw new Error('the index broke')
  })
  expect(await workspace.writeNoteText(PLAN, WORDS, AFTER)).toBe(true)
  expect(workspace.undone.stack).toHaveLength(1)
  expect(disk.files.get(PLAN)).toBe(AFTER)
})
test('a note whose file went is not written there, and is not said to be on its way', async () => {
  await workspace.open(PLAN)
  const open = note()
  if (!open) throw new Error('Plan.md did not open')
  await seen()
  disk.files.delete(PLAN)
  open.edited([{ from: 0, to: 0, insert: 'more ' }], `more ${WORDS}`)
  const got = await workspace.saveNow(open, PLAN)
  expect(got).toEqual({ kind: 'gone', why: 'its file went' })
  expect(open.path).toBeNull()
  expect(disk.files.has(PLAN)).toBe(false)
})
test('words the scratchpad adds to an open note whose write is refused stay unsaved in it', async () => {
  const { pad } = await import('../src/lib/scratchpad/src/api')
  const scratchpad = await pad()
  vi.spyOn(scratchpad, 'where').mockResolvedValue(PLAN)
  await workspace.open(PLAN)
  refusing.gate = true
  await expect(scratchpad.append('Added')).rejects.toThrow()
  expect(note()?.text).toBe(`${WORDS}\nAdded\n`)
  expect(note()?.dirty).toBe(true)
  expect(disk.files.get(PLAN)).toBe(WORDS)
})
test('a note that opens while its links are rewritten is not told the new words are on its disk before they are', async () => {
  refusing.opening = true
  refusing.times = 1
  await workspace.rename(`${ROOT}/Idea.md`, 'Goal.md')
  await workspace.writesSettled()
  expect(refusing.held).toEqual([WORDS])
  expect(workspace.documentAt(PLAN)?.onDisk).toBe(disk.files.get(PLAN))
})
