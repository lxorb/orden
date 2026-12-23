import { providePort } from '@orden/contracts'
import { beforeEach, expect, test, vi } from 'vitest'

const disk = vi.hoisted(() => new Map<string, unknown>())
vi.mock('./tauri', async (original) => ({
  ...(await original<typeof import('./tauri')>()),
  isNative: true,
  invoke: (command: string, args: { path: string; bytes?: Uint8Array; content?: string }) => {
    if (command === 'file_there') return Promise.resolve(disk.has(args.path))
    if (command === 'look_note') return Promise.resolve({ kind: 'text', text: disk.get(args.path), token: 't' })
    if (command.startsWith('write_')) disk.set(args.path, args.bytes ?? args.content)
    return Promise.resolve(null)
  },
}))
const { look, picturesBeside, writeArrivedOver, writeNoteOver } = await import('./note-files')
const { fetchPicturesWith } = await import('./images')
const { invoke } = await import('./writes')

const HASH = 'c3'.repeat(32)
const OTHER = '4e'.repeat(32)
const NOTE = '/Trips/Lisbon.md'
const PICTURE = `/Trips/assets/${HASH}.png`
const words = `![tram](https://orden.so/i/${HASH}.png)\n`
const filed = `![tram](assets/${HASH}.png)\n`
const fetched = vi.fn(async () => new Blob([new Uint8Array([9])]))
beforeEach(() => {
  disk.clear()
  fetchPicturesWith(fetched)
  providePort('writes.gate', {
    refuses: (path) => (path.startsWith('/Shared/') ? 'read' : null),
    holdsSpaceAt: () => false,
  })
})
test('the pipe hands on the words of the file, a reader of the note gets the addresses, and a read writes nothing', async () => {
  disk.set(NOTE, filed)
  expect(await invoke('look_note', { path: NOTE })).toEqual({ kind: 'text', text: filed, token: 't' })
  expect(await look(NOTE)).toEqual({ kind: 'text', text: words, token: 't' })
  expect([...disk]).toEqual([[NOTE, filed]])
  expect(fetched).not.toHaveBeenCalled()
})
test('old addresses of the account are filed too, other pictures and other kinds of file stay as they are', async () => {
  const others = `![](https://example.com/i/${OTHER}.png) ![](assets/${HASH.slice(0, 16)}.png) ![](../assets/${OTHER}.png)`
  await writeNoteOver(NOTE, `![](https://nibeditor.com/i/${OTHER.toUpperCase()}.jpg) ${others}`, undefined)
  expect(disk.get(NOTE)).toBe(`![](assets/${OTHER}.jpg) ${others}`)
  expect(await look(NOTE)).toMatchObject({ text: `![](https://orden.so/i/${OTHER}.jpg) ${others}` })
  await writeNoteOver('/Trips/data.base', words, undefined)
  expect(disk.get('/Trips/data.base')).toBe(words)
})
test('a picture lands beside a note that is written or opened, and in a space shared to read only by sync', async () => {
  await writeNoteOver(NOTE, words, undefined)
  await vi.waitFor(() => expect(disk.get(PICTURE)).toEqual(new Uint8Array([9])))
  await picturesBeside('/Shared/Plan.md', words)
  expect(disk.has(`/Shared/assets/${HASH}.png`)).toBe(false)
  await writeArrivedOver('/Shared/Plan.md', words, 'none')
  await vi.waitFor(() => expect(disk.has(`/Shared/assets/${HASH}.png`)).toBe(true))
})
