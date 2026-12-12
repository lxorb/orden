import { afterEach, describe, expect, test, vi } from 'vitest'

const order = vi.hoisted(() => [] as string[])
vi.mock('./tauri', () => ({
  invoke: (command: string, args: { path: string; arrived?: boolean }) => {
    order.push(`${command} ${args.path}${args.arrived ? ' arrived' : ''}`)
    return Promise.resolve(undefined)
  },
}))
vi.mock('./windows', () => ({
  windows: { alone: true, say: () => undefined },
  oneWriteAt: (_path: string, run: (turn: { write: (work: () => unknown) => unknown }) => Promise<unknown>) =>
    run({ write: (work) => work() }),
}))
const { hearNoteWrites, writeArrived, writeInTurn, writeTaking } = await import('./note-files')
afterEach(() => {
  order.length = 0
})
describe('a note the app writes', () => {
  test('is heard once it is on the disk, so sync learns of it where no watcher runs', async () => {
    const deaf = hearNoteWrites((path) => order.push(`heard ${path}`))
    await writeInTurn('/s/Plan.md', 'words')
    await writeTaking('/s/Tasks.md', '- [x] done')
    deaf()
    expect(order).toEqual(['write_note /s/Plan.md', 'heard /s/Plan.md', 'write_note /s/Tasks.md', 'heard /s/Tasks.md'])
  })
  test('is not heard when sync itself wrote what arrived', async () => {
    const deaf = hearNoteWrites((path) => order.push(`heard ${path}`))
    await writeArrived('/s/Plan.md', 'theirs')
    deaf()
    expect(order).toEqual(['write_note /s/Plan.md arrived'])
  })
  test('is heard by nobody once the ear went away, and a newer ear outlives an older one', async () => {
    const first = hearNoteWrites((path) => order.push(`first ${path}`))
    const second = hearNoteWrites((path) => order.push(`second ${path}`))
    first()
    await writeInTurn('/s/a.md', 'a')
    second()
    await writeInTurn('/s/b.md', 'b')
    expect(order).toEqual(['write_note /s/a.md', 'second /s/a.md', 'write_note /s/b.md'])
  })
})
