import 'fake-indexeddb/auto'
import { describe, expect, test, vi } from 'vitest'
import type { Planned } from './plan'
import { overRead, saved } from '../../../../test/look'

const { webInvoke } = await import('../../web-backend/src/web/commands')
const PIECE = 4 * 1024 * 1024
vi.mock('../../platform/src/tauri', () => ({
  invoke: (command: string, args: Record<string, unknown>) => {
    if (command === 'read_file') expect(args.most).toBe(PIECE)
    return webInvoke(command, args)
  },
}))
const { hashesOf, verified } = await import('./verify')
const UNREAD = 'Could not be read back after it was written.'
const DIFFERS = 'What was written differs from the source.'
const note = (text: string): Planned => ({ kind: 'note', path: 'Plan.md', text })
const file = (path: string, bytes: Uint8Array): Planned => ({ kind: 'file', path, bytes: async () => bytes })
const judged = async (file: Planned, path: string) => verified(file, path, await hashesOf(file))
const written = (path: string, bytes: Uint8Array) =>
  overRead(webInvoke, 'write_bytes', { path: `/Brain/${path}`, bytes })
describe('what an import wrote, read back from the browser', () => {
  test('a note is there, differs or is gone', async () => {
    await saved(webInvoke, '/Brain/Plan.md', 'Zürich 📅 2026-10-06\n')
    expect(await judged(note('Zürich 📅 2026-10-06\n'), '/Brain/Plan.md')).toBeNull()
    expect(await judged(note('Zürich 📅 2026-10-07\n'), '/Brain/Plan.md')).toBe(DIFFERS)
    expect(await judged(note('Zürich'), '/Brain/Gone.md')).toBe(UNREAD)
  })
  test.each(['a.png', 'Report.docx', 'Board.canvas', 'words.txt'])('%s is there, differs or is gone', async (path) => {
    const bytes = new TextEncoder().encode('{"nodes":[]}')
    const at = `/Brain/${path}`
    await written(path, bytes)
    expect(await judged(file(path, bytes), at)).toBeNull()
    expect(await judged(file(path, bytes.slice(1)), at)).toBe(DIFFERS)
    expect(await judged(file(path, bytes.slice(0, -1)), at)).toBe(DIFFERS)
    expect(await judged(file(path, Uint8Array.from([...bytes, 32])), at)).toBe(DIFFERS)
    await overRead(webInvoke, 'delete_note', { path: at })
    expect(await judged(file(path, bytes), at)).toBe(UNREAD)
  })
  test('an empty file is there', async () => {
    await written('empty.png', new Uint8Array())
    expect(await judged(file('empty.png', new Uint8Array()), '/Brain/empty.png')).toBeNull()
  })
  test('a large file is read piece by piece, to its last byte', async () => {
    const film = new Uint8Array(PIECE + 5).map((_, at) => at % 251)
    await written('film.mp4', film)
    expect(await judged(file('film.mp4', film), '/Brain/film.mp4')).toBeNull()
    const other = film.slice()
    other[PIECE + 4] = 255
    expect(await judged(file('film.mp4', other), '/Brain/film.mp4')).toBe(DIFFERS)
  })
})
