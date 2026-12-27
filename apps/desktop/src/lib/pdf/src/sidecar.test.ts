import { beforeEach, describe, expect, test, vi } from 'vitest'
import { withTook } from '../../../../test/look'

const disk = { refuse: false, written: [] as string[], slow: 0, between: null as string | null }
const now = () => disk.written.at(-1) ?? ''
vi.mock('../../platform/src/tauri', () => ({
  invoke: withTook(async (command: string, args?: Record<string, unknown>) => {
    if (command === 'look_note') {
      if (disk.refuse) throw new Error('could not read the sidecar')
      return now() ? { kind: 'text', text: now(), token: `f.${disk.written.length}` } : { kind: 'gone' }
    }
    if (command !== 'write_note' && command !== 'delete_note') return undefined
    await new Promise((done) => setTimeout(done, disk.slow))
    if (disk.between !== null) disk.written.push(disk.between)
    disk.between = null
    const was = args?.was as 'none' | { token: string }
    if (was === 'none' ? now() : was.token !== `f.${disk.written.length}`) return 'changed'
    disk.written.push(command === 'write_note' ? String(args?.content) : '')
    return null
  }),
}))
const { editHighlights, loadHighlights } = await import('./sidecar')
const { readSheet, writeSheet } = await import('./highlights')
const { hearWrites } = await import('../../file-writes/src/api')
import { forReader } from '../../platform/src/api'
import type { Highlight } from './highlights'
const PAPER = forReader('/space/paper.pdf')
const mark = (id: string): Highlight => ({
  id,
  page: 1,
  text: id,
  quads: [[0, 0, 1, 0, 0, 1, 1, 1]],
  colour: 0,
  created: 1,
})
beforeEach(() => {
  disk.refuse = false
  disk.written = []
  disk.slow = 0
  disk.between = null
})
describe('the marks on a PDF', () => {
  test('start empty and are written where there are none yet', async () => {
    const sheet = await loadHighlights(PAPER)
    expect(sheet.highlights).toEqual([])
    expect(await editHighlights(PAPER, (now) => now)).toMatchObject({ highlights: [] })
    expect(disk.written).toEqual([])
  })
  test('are left alone where the sidecar is there and will not read', async () => {
    disk.refuse = true
    expect(await editHighlights(PAPER, (now) => now)).toBe('unreadable')
    expect(disk.written).toEqual([])
  })
  test('say why they were left alone: unread, damaged, or written by a newer Orden', async () => {
    disk.written = ['{ "version": 1, "highlights": [']
    expect(await editHighlights(PAPER, (now) => now)).toBe('damaged')
    disk.written = [JSON.stringify({ version: 99, highlights: [] })]
    expect(await editHighlights(PAPER, (now) => now)).toBe('newer')
    expect(disk.written).toHaveLength(1)
  })
  test('changed at once, by the viewer and by the calls of an agent, keep every change', async () => {
    disk.slow = 20
    const adding = (id: string) =>
      editHighlights(PAPER, (now) => ({
        ...now,
        highlights: [...now.highlights, mark(id)],
      }))
    await Promise.all([adding('a'), adding('b'), adding('c')])
    await editHighlights(PAPER, (now) => ({
      ...now,
      highlights: now.highlights.filter((one) => one.id !== 'b'),
    }))
    const kept = readSheet(disk.written.at(-1) ?? '')
    expect(kept.highlights.map((one) => one.id)).toEqual(['a', 'c'])
  })
  test('keep what another device or program wrote between the read and the write (lxorb/orden-issues#2275)', async () => {
    disk.written = [writeSheet({ version: 1, highlights: [mark('a')] })]
    disk.between = writeSheet({ version: 1, highlights: [mark('a'), mark('theirs')] })
    await editHighlights(PAPER, (now) => ({ ...now, highlights: [...now.highlights, mark('mine')] }))
    expect(readSheet(now()).highlights.map((one) => one.id)).toEqual(['a', 'mine', 'theirs'])
    await editHighlights(PAPER, (now) => ({ ...now, highlights: [] }))
    expect(now()).toBe('')
  })
  test('tell sync the sidecar was made the first time and written after', async () => {
    const told: string[] = []
    const stop = hearWrites({
      there: () => Promise.resolve(disk.written.length > 0),
      made: (path) => {
        told.push(`made ${path}`)
        return Promise.resolve()
      },
      wrote: (path, content) => void told.push(`wrote ${path} ${readSheet(content).highlights.length}`),
    })
    await editHighlights(PAPER, (now) => ({ ...now, highlights: [mark('a')] }))
    await editHighlights(PAPER, (now) => ({ ...now, highlights: [...now.highlights, mark('b')] }))
    stop()
    expect(told).toEqual(['made /space/paper.pdf.highlights.json', 'wrote /space/paper.pdf.highlights.json 2'])
  })
})
