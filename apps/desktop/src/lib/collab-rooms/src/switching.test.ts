import { describe, expect, test, vi } from 'vitest'
import { EditorState } from '@orden/editor'
import * as sockets from '../../../../test/room-sockets'

vi.mock('../../platform/src/late', async () => ({
  Line: (await import('../../../../test/room-sockets')).FakeSocket,
}))
const { Room } = await import('./room')
const { NoteDoc } = await import('../../documents/src/api')
function words(note: InstanceType<typeof NoteDoc>): string {
  return note.text
}
function paneOn(note: InstanceType<typeof NoteDoc>) {
  const view = {
    state: EditorState.create({ doc: note.live.text }),
    dispatch(spec: Parameters<EditorState['update']>[0]) {
      view.state = view.state.update(spec).state
    },
  }
  note.live.join(view)
  return view
}
function settled(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0))
}
function previewing(path: string, words: string): InstanceType<typeof NoteDoc> {
  return new NoteDoc(
    { kind: 'note', path, name: path.split('/').at(-1) ?? path, text: words, dirty: false },
    () => undefined,
  )
}
function joining(note: InstanceType<typeof NoteDoc>, hash: string) {
  const room = new Room({
    ...sockets.entering(),
    note: note.live,
    hash,
    digest: (text: string) => Promise.resolve(text),
    apart: () => Promise.resolve('take' as const),
  })
  return { room, socket: sockets.latest() }
}
function carry(socket: sockets.FakeSocket, server: sockets.Server) {
  for (const message of socket.take()) {
    const back = server.answer(message)
    if (back) socket.wire.heard(back)
  }
}
describe('a room answering after the tab has moved on', () => {
  test('a room that has been left carries nothing at all', async () => {
    const note = previewing('/space/a.md', '# A\n')
    const a = new sockets.Server('# A\n')
    const held = joining(note, '# A\n')
    held.socket.arrive()
    carry(held.socket, a)
    held.room.leave()
    note.live.replace('# A\nwritten after leaving\n')
    await settled()
    carry(held.socket, a)
    expect(a.words).toBe('# A\n')
  })
})
describe('pressing undo', () => {
  test('a note re-read from disk is not a step to go back to', () => {
    const note = previewing('/space/a.md', '# A\n')
    const pane = paneOn(note)
    note.replace('# A, changed by another program\n', false)
    expect(note.live.undo(pane)).toBe(false)
    expect(words(note)).toBe('# A, changed by another program\n')
    expect(note.dirty).toBe(false)
  })
  test('a version put back is a step to go back to, because somebody asked for it', () => {
    const note = previewing('/space/a.md', '# A, as it is now\n')
    const pane = paneOn(note)
    note.replace('# A, as it was\n')
    expect(note.dirty).toBe(true)
    expect(note.live.undo(pane)).toBe(true)
    expect(words(note)).toBe('# A, as it is now\n')
  })
  test('a room bringing another device’s words over is nobody’s undo', () => {
    const note = previewing('/space/b.md', '# B\n')
    const pane = paneOn(note)
    note.live.arrived([{ from: 3, to: 3, insert: ' from the phone' }])
    expect(note.live.undo(pane)).toBe(false)
    expect(words(note)).toBe('# B from the phone\n')
  })
})
