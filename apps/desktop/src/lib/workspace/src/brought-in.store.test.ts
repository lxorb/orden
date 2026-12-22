import { expect, test, vi } from 'vitest'

const held = vi.hoisted(() => {
  ;(globalThis as { window?: unknown }).window = {
    __TAURI_INTERNALS__: {},
    __TAURI_OS_PLUGIN_INTERNALS__: { platform: 'linux' },
  }
  return { disk: null as import('../../../../test/disk').Disk | null }
})
vi.mock('../../crate/src/api', async (original) => ({
  ...(await original<typeof import('../../crate/src/api')>()),
  invoke: (command: string, args?: Record<string, unknown>) => held.disk!.invoke(command, args),
}))
const readOnly = vi.hoisted(() => new Set<string>())
vi.mock('../../sharing/src/api', async (original) => {
  const real = await original<typeof import('../../sharing/src/api')>()
  return { ...real, canWriteAt: (path: string) => !readOnly.has(path) && real.canWriteAt(path) }
})
const { Disk, memoryStorage } = await import('../../../../test/disk')
const disk = new Disk()
held.disk = disk
vi.stubGlobal('localStorage', memoryStorage())
const { notices, workspace } = await import('./api')
const { links } = await import('../../link-index/src/api')
const { startup } = await import('../../launch/src/api')
void startup.shown()
test('files brought in never land in a folder that may only be read: none is named as landed, and the person is told', async () => {
  const { gateNote } = await notices()
  readOnly.add('/notes/Theirs')
  workspace.changeSpaces(() => [{ id: 'theirs', name: 'Theirs', root: '/notes/Theirs' }])
  const landed = await workspace.bringIn([new File(['a'], 'a.md')], '/notes/Theirs', true, true)
  expect(landed).toEqual([])
  expect(workspace.entryAt('/notes/Theirs/a.md')).toBeNull()
  expect(gateNote.said).toBe('This folder is shared with you to read')
  gateNote.dismiss()
  readOnly.clear()
})
test('a copy, a move, an undone move or an own copy into a folder that may only be read lands nothing there, and the person is told each time', async () => {
  const { gateNote } = await notices()
  disk.folders.add('/notes/Mine')
  disk.folders.add('/notes/Theirs')
  disk.files.set('/notes/Mine/a.md', 'a')
  readOnly.add('/notes/Theirs')
  workspace.changeSpaces(() => [
    { id: 'mine', name: 'Mine', root: '/notes/Mine' },
    { id: 'theirs', name: 'Theirs', root: '/notes/Theirs' },
  ])
  workspace.activeSpaceId = 'mine'
  await workspace.loadTree()
  await workspace.open('/notes/Mine/a.md')
  const note = workspace.active?.note
  const tries = [
    () => workspace.copyMany(['/notes/Mine/a.md'], '/notes/Theirs', true),
    () => workspace.moveMany(['/notes/Mine/a.md'], '/notes/Theirs', false, true),
    () => workspace.moveMany(['/notes/Mine/a.md'], '/notes/Theirs', true),
    () => (note ? workspace.copyOwn(note, '/notes/Theirs') : Promise.resolve()),
  ]
  const told: (string | null)[] = []
  for (const one of tries) {
    gateNote.dismiss()
    await one()
    told.push(gateNote.said)
  }
  expect(told).toEqual(tries.map(() => 'This folder is shared with you to read'))
  expect([...disk.files.keys()].filter((path) => path.startsWith('/notes/Theirs/'))).toEqual([])
  expect(disk.files.get('/notes/Mine/a.md')).toBe('a')
  gateNote.dismiss()
  readOnly.clear()
})
test('files brought in land byte for byte: a picture address, a text that is not UTF-8, a byte order mark, a zip', async () => {
  disk.folders.add('/notes/Mine')
  workspace.changeSpaces(() => [{ id: 'mine', name: 'Mine', root: '/notes/Mine' }])
  workspace.activeSpaceId = 'mine'
  await workspace.loadTree()
  await links.scanned()
  const picture = `![](https://orden.so/i/${'a'.repeat(64)}.png)\n\n[[Latin]]\n`
  const original: Record<string, number[]> = {
    'Trip.md': [...new TextEncoder().encode(picture)],
    'Latin.md': [0x63, 0x61, 0x66, 0xe9],
    'Marked.md': [0xef, 0xbb, 0xbf, 0x23, 0x20, 0x41],
    'Report.pages': [0x50, 0x4b, 0x03, 0x04, 0xff, 0x00],
  }
  const given = Object.entries(original).map(([name, bytes]) => new File([new Uint8Array(bytes)], name))
  expect(await workspace.bringIn(given, '/notes/Mine', true, true)).toEqual(given)
  const landed = (name: string) => {
    const kept = disk.files.get(`/notes/Mine/${name}`) ?? ''
    return Array.from({ length: kept.length }, (_, at) => kept.charCodeAt(at))
  }
  expect(Object.fromEntries(Object.keys(original).map((name) => [name, landed(name)]))).toEqual(original)
  expect(links.backlinks('/notes/Mine/Latin.md').map((one) => one.path)).toEqual(['Trip.md'])
  await workspace.open('/notes/Mine/Trip.md')
  expect(workspace.active?.doc).toBe(picture)
})
