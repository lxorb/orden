import { ChangedSince } from '@orden/contracts'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { elapse } from '../../../../test/effects/settle'

const order = vi.hoisted(() => [] as string[])
const sent = vi.hoisted((): { was: unknown[]; answer: unknown; look: unknown } => ({
  was: [],
  answer: undefined,
  look: { kind: 'unread' },
}))
vi.mock('./tauri', () => ({
  invoke: (command: string, args: { path: string; arrived?: boolean; was?: unknown }) => {
    order.push(`${command} ${args.path}${args.arrived ? ' arrived' : ''}`)
    if ('was' in args) sent.was.push(args.was)
    return Promise.resolve(command === 'look_note' ? sent.look : sent.answer)
  },
}))
vi.mock('./windows', () => ({
  windows: { alone: true, say: () => undefined },
  oneWriteAt: (_path: string, run: (turn: { write: (work: () => unknown) => unknown }) => Promise<unknown>) =>
    run({ write: (work) => work() }),
}))
const { hearNoteWrites, keepVersion, writeArrivedOver, writeInTurn, writeTaking } = await import('./note-files')
afterEach(() => {
  order.length = 0
  sent.was.length = 0
  sent.answer = undefined
})
describe('a note written over what was read', () => {
  test('hands the token of the read, or that no file was seen, to the command', async () => {
    await writeInTurn('/s/a.md', 'mine', { kind: 'text', text: 'theirs', token: 't1' })
    await writeInTurn('/s/b.md', 'mine', { kind: 'unread', token: 't2' })
    await writeInTurn('/s/c.md', 'mine', { kind: 'text', text: 'theirs' })
    await writeInTurn('/s/d.md', 'mine', { kind: 'gone' })
    await writeInTurn('/s/e.md', 'mine', { kind: 'unread' })
    expect(sent.was).toEqual([{ token: 't1' }, { token: 't2' }, { token: undefined }, 'none'])
  })
  test('throws ChangedSince when the command says the file changed, and nobody hears a write', async () => {
    const deaf = hearNoteWrites((path) => order.push(`heard ${path}`))
    sent.answer = 'changed'
    const wrote = writeInTurn('/s/a.md', 'mine', { kind: 'text', text: 'theirs', token: 't1' })
    await expect(wrote).rejects.toBeInstanceOf(ChangedSince)
    deaf()
    expect(order).toEqual(['write_note /s/a.md'])
  })
  test('that arrived hands its read on as well, makes a folder only where no file was seen, and nobody hears it', async () => {
    const deaf = hearNoteWrites((path) => order.push(`heard ${path}`))
    await writeArrivedOver('/s/a.md', 'theirs', { kind: 'text', text: 'mine', token: 't1' })
    sent.answer = 'changed'
    await expect(writeArrivedOver('/s/a.md', 'theirs', 'none')).rejects.toBeInstanceOf(ChangedSince)
    deaf()
    expect(sent.was).toEqual([{ token: 't1' }, 'none'])
    expect(order).toEqual(['write_note /s/a.md arrived', 'create_folder /s arrived', 'write_note /s/a.md arrived'])
  })
})
describe('a note the app writes', () => {
  test('is heard once it is on the disk, so sync learns of it where no watcher runs', async () => {
    const deaf = hearNoteWrites((path) => order.push(`heard ${path}`))
    await writeInTurn('/s/Plan.md', 'words', { kind: 'unread' })
    sent.look = { kind: 'text', text: '- [ ] done', token: 't1' }
    await writeTaking('/s/Tasks.md', '- [x] done', 'there')
    deaf()
    expect(order).toEqual([
      'write_note /s/Plan.md',
      'heard /s/Plan.md',
      'look_note /s/Tasks.md',
      'write_note /s/Tasks.md',
      'heard /s/Tasks.md',
    ])
    expect(sent.was).toEqual([{ token: 't1' }])
  })
  test('over a file that has to be there makes neither it nor its folder again once it is gone', async () => {
    sent.look = { kind: 'gone' }
    await expect(writeTaking('/s/F/a.url', 'words', 'there')).rejects.toBeInstanceOf(ChangedSince)
    expect(order).toEqual(['look_note /s/F/a.url'])
  })
  test('is not waited for by a version that never answers', async () => {
    vi.useFakeTimers()
    sent.answer = new Promise(() => undefined)
    const kept = keepVersion('/s/a.md', 'words')
    await elapse(10_000)
    vi.useRealTimers()
    expect(await kept).toBe(false)
  })
  test('is heard by nobody once the ear went away, and a newer ear outlives an older one', async () => {
    const first = hearNoteWrites((path) => order.push(`first ${path}`))
    const second = hearNoteWrites((path) => order.push(`second ${path}`))
    first()
    await writeInTurn('/s/a.md', 'a', { kind: 'unread' })
    second()
    await writeInTurn('/s/b.md', 'b', { kind: 'unread' })
    expect(order).toEqual(['write_note /s/a.md', 'second /s/a.md', 'write_note /s/b.md'])
  })
})
