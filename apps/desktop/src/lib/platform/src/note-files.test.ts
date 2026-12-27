import { ChangedSince } from '@orden/contracts'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { elapse } from '../../../../test/effects/settle'
import { tokenOf, withTook } from '../../../../test/look'

const order = vi.hoisted(() => [] as string[])
const sent = vi.hoisted((): { was: unknown[]; answer: unknown; look: unknown } => ({
  was: [],
  answer: undefined,
  look: { kind: 'unread' },
}))
vi.mock('./tauri', () => ({
  invoke: withTook((command: string, args: { path: string; arrived?: boolean; was?: unknown }) => {
    order.push(`${command} ${args.path}${args.arrived ? ' arrived' : ''}`)
    if ('was' in args) sent.was.push(args.was)
    return Promise.resolve(command === 'look_note' ? sent.look : sent.answer)
  }),
}))
const { keepVersion, writeArrivedOver, writeNoteOver } = await import('./note-files')
afterEach(() => {
  order.length = 0
  sent.was.length = 0
  sent.answer = undefined
})
describe('a note written over what was read', () => {
  test('hands the token of the read, or that no file was seen, to the command', async () => {
    await writeNoteOver('/s/a.md', 'mine', { kind: 'text', text: 'theirs', token: 't1' })
    await writeNoteOver('/s/b.md', 'mine', { kind: 'unread', token: 't2' })
    await writeNoteOver('/s/c.md', 'mine', { kind: 'text', text: 'theirs' })
    await writeNoteOver('/s/d.md', 'mine', 'none')
    expect(sent.was).toEqual([{ token: 't1' }, { token: 't2' }, { token: undefined }, 'none'])
  })
  test('gives back the words it sent with the token of the file they are in now', async () => {
    const now = await writeNoteOver('/s/a.md', 'mine', { kind: 'text', text: 'theirs', token: 't1' })
    expect(now).toEqual({ kind: 'text', text: 'mine', token: tokenOf('mine') })
  })
  test('throws ChangedSince when the command says the file changed', async () => {
    sent.answer = 'changed'
    const wrote = writeNoteOver('/s/a.md', 'mine', { kind: 'text', text: 'theirs', token: 't1' })
    await expect(wrote).rejects.toBeInstanceOf(ChangedSince)
    expect(order).toEqual(['write_note /s/a.md'])
  })
  test('that arrived hands its read on as well and makes a folder only where no file was seen', async () => {
    await writeArrivedOver('/s/a.md', 'theirs', { kind: 'text', text: 'mine', token: 't1' })
    sent.answer = 'changed'
    await expect(writeArrivedOver('/s/a.md', 'theirs', 'none')).rejects.toBeInstanceOf(ChangedSince)
    expect(sent.was).toEqual([{ token: 't1' }, 'none'])
    expect(order).toEqual(['write_note /s/a.md arrived', 'create_folder /s arrived', 'write_note /s/a.md arrived'])
  })
})
describe('a note the app writes', () => {
  test('is not waited for by a version that never answers', async () => {
    vi.useFakeTimers()
    sent.answer = new Promise(() => undefined)
    const kept = expect(keepVersion('/s/a.md', 'words')).rejects.toThrow('a could not be written.')
    await elapse(10_000)
    vi.useRealTimers()
    await kept
  })
})
