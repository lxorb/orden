import 'fake-indexeddb/auto'
import { describe, expect, test, vi } from 'vitest'
import { overRead, saved } from '../../../../test/look'

const { webInvoke } = await import('../../web-backend/src/web/commands')
const PIECE = 4 * 1024 * 1024
vi.mock('../../platform/src/tauri', () => ({
  invoke: (command: string, args: Record<string, unknown>) => {
    if (command === 'read_file') expect(args.most).toBe(PIECE)
    return webInvoke(command, args)
  },
}))
const { verified } = await import('./verify')
const { sha256 } = await import('../../platform/src/api')
const UNREAD = 'Could not be read back after it was written.'
const DIFFERS = 'What was written differs from the source.'
const judged = async (bytes: Uint8Array | string, path: string) => verified(path, await sha256(bytes))
const written = (path: string, bytes: Uint8Array) => overRead(webInvoke, 'write_bytes', { path, bytes })
describe('what an import wrote, read back from the browser', () => {
  test('a note is there, differs or is gone', async () => {
    await saved(webInvoke, '/Brain/Plan.md', 'Zürich 📅 2026-10-06\n')
    expect(await judged('Zürich 📅 2026-10-06\n', '/Brain/Plan.md')).toBeNull()
    expect(await judged('Zürich 📅 2026-10-07\n', '/Brain/Plan.md')).toBe(DIFFERS)
    expect(await judged('Zürich', '/Brain/Gone.md')).toBe(UNREAD)
  })
  test.each(['a.png', 'Report.docx', 'Board.canvas', 'words.txt'])('%s is there, differs or is gone', async (name) => {
    const bytes = new TextEncoder().encode('{"nodes":[]}')
    const path = `/Brain/${name}`
    await written(path, bytes)
    expect(await judged(bytes, path)).toBeNull()
    expect(await judged(bytes.slice(1), path)).toBe(DIFFERS)
    await overRead(webInvoke, 'delete_note', { path })
    expect(await judged(bytes, path)).toBe(UNREAD)
  })
  test('an empty file is there', async () => {
    await written('/Brain/empty.png', new Uint8Array())
    expect(await judged(new Uint8Array(), '/Brain/empty.png')).toBeNull()
  })
  test('a large file is read piece by piece, to its last byte', async () => {
    const film = new Uint8Array(PIECE + 5).map((_, at) => at % 251)
    await written('/Brain/film.mp4', film)
    expect(await judged(film, '/Brain/film.mp4')).toBeNull()
    const other = film.slice()
    other[PIECE + 4] = 255
    expect(await judged(other, '/Brain/film.mp4')).toBe(DIFFERS)
  })
})
