import '../../sync-ports'
import { needPort, providePort } from '@orden/contracts'
import { expect, test, vi } from 'vitest'
import { withLook } from '../../../../test/look'

const { Disk, memoryStorage } = await import('../../../../test/disk')
const d = new Disk()
const ROOT = '/s'
const PATH = '/s/Plan.md'
const ends = new Set(['delete_note', 'trash_item'])
const kept: string[] = []
const race = {
  saveRead: null as { read: () => void; until: Promise<void> } | null,
  letRead: (): void => undefined,
  wrote: (): void => undefined,
  written: Promise.resolve(),
}
providePort('backend.web', {
  invoke: withLook(async <T>(command: string, args?: Record<string, unknown>) => {
    const asked = command === 'path_exists' ? 'file_there' : command
    if (command === 'read_note' && args?.path === PATH && race.saveRead) {
      const reading = race.saveRead
      race.saveRead = null
      const out = await d.invoke(asked, args)
      reading.read()
      await reading.until
      return out as T
    }
    if (command === 'snapshot_note' && args?.path === PATH) kept.push(String(args.content))
    const out = await d.invoke(asked, args)
    if (ends.has(command) || (command === 'write_note' && args?.arrived === true)) {
      race.letRead()
      await race.written
    }
    if (command === 'write_note' && args?.path === PATH && args.arrived !== true) race.wrote()
    return out as T
  }),
})
vi.stubGlobal('localStorage', memoryStorage())
const { workspace, acrossStarting } = await import('../../workspace/src/api')
await (await acrossStarting()).startAcross()
const { appWorld } = await import('./api')
const synced = needPort('sync.workspace')
const telling: Parameters<typeof appWorld>[1] = {
  holdingWrites: (from, run, stalled) => {
    race.letRead()
    return synced.holdingWrites(from, run, stalled)
  },
  moved: () => Promise.resolve(),
  gone: async (path, kind, back) => {
    await synced.fileGone(path, kind, back)
    synced.heardGone(path)
  },
  written: (path) => synced.fileWritten(path),
}
async function savedWhileSync(act: (disk: ReturnType<typeof appWorld>['disk']) => Promise<unknown>) {
  d.reset()
  kept.length = 0
  d.folders.add(ROOT)
  d.files.set(PATH, 'plan\n')
  workspace.spaces = [{ id: 'S', name: 's', root: ROOT }]
  workspace.activeSpaceId = 'S'
  await workspace.loadTree()
  await workspace.open(PATH)
  workspace.active!.note.replace('plan, typed\n')
  race.written = new Promise<void>((resolve) => (race.wrote = resolve))
  const reading = new Promise<void>((read) => {
    race.saveRead = { read, until: new Promise<void>((resolve) => (race.letRead = resolve)) }
  })
  const saving = workspace.savingSettled()
  await reading
  await Promise.all([act(appWorld(() => null, telling).disk), saving.finally(race.wrote)])
}
test('a save that read the note before sync removed it does not bring the file back, and its words are kept with the delete', async () => {
  await savedWhileSync((disk) => disk.remove(PATH, 'file'))
  expect(d.files.has(PATH)).toBe(false)
  expect(kept.at(-1)).toBe('plan, typed\n')
})
test('a save that read the note before sync put it in the bin does not bring the file back', async () => {
  await savedWhileSync((disk) => disk.trash?.(PATH) ?? Promise.reject(new Error('no bin')))
  expect(d.files.has(PATH)).toBe(false)
})
test('a save that read the note before sync wrote what another device changed keeps its words, and sync leaves the file to fold both in', async () => {
  const refused = savedWhileSync((disk) => disk.write(PATH, 'plan\ntheirs\n', { kind: 'text', text: 'plan\n' }))
  await expect(refused).rejects.toMatchObject({ name: 'ChangedSince' })
  await workspace.savingSettled()
  const note = workspace.active!.note
  expect(d.files.get(PATH)).toBe('plan, typed\n')
  expect(note.latest).toBe('plan, typed\n')
  expect(note.dirty).toBe(false)
})
