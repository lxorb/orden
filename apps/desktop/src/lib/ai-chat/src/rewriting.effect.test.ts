import { EditorState, EditorView, SharedDoc, sharing } from '@orden/editor'
import { expect, test, vi } from 'vitest'

const completed = vi.hoisted(() => ({
  count: 0,
  stream: (_: string): void => undefined,
  end: (_?: Error): void => undefined,
}))
vi.mock('../../ai-providers/src/api', () => ({
  complete: ({ stream }: { stream: (piece: string) => void }) => {
    completed.count++
    completed.stream = stream
    return new Promise<void>((done, failed) => (completed.end = (error) => (error ? failed(error) : done())))
  },
  ai: { providerFor: () => ({ id: 'p', model: 'm' }) },
}))
const diary = vi.hoisted(() => ({ live: null as object | null }))
vi.mock('../../workspace/src/api', () => ({
  workspace: {
    get tabs() {
      return [{ path: '/notes/Private/Diary.md', note: { live: diary.live } }]
    },
  },
}))
vi.mock('../../protect/src/api', () => ({
  protection: { agentsMay: (path?: string | null) => path !== '/notes/Private/Diary.md' },
}))
const { rewriting } = await import('./rewriting.svelte')
function viewOf(doc: string, from: number, to: number): EditorView {
  const parent = document.createElement('div')
  document.body.append(parent)
  return new EditorView({
    parent,
    state: EditorState.create({ doc, selection: { anchor: from, head: to }, extensions: sharing() }),
  })
}
async function rewritten(view: EditorView, words: string, error?: Error): Promise<void> {
  rewriting.show(view)
  rewriting.run('shorter')
  completed.stream(words)
  completed.end(error)
  await vi.waitFor(() => expect(rewriting.now?.is).not.toBe('running'))
}
test('a rewrite cut short is not put in place of the words it was made from', async () => {
  const view = viewOf('Notes. A heron stands still. The end.', 7, 28)
  await rewritten(view, 'A heron', new Error('Length limit'))
  rewriting.accept()
  expect(view.state.doc.toString()).toBe('Notes. A heron stands still. The end.')
  expect(rewriting.now?.trouble).toBe('Length limit')
  rewriting.close()
  view.destroy()
})
test('a rewrite taken after the note changed above its words replaces those words', async () => {
  const view = viewOf('Notes. A heron stands still. The end.', 7, 28)
  await rewritten(view, 'A heron waits.')
  view.dispatch({ changes: { from: 0, insert: 'Synced from the phone. ' } })
  rewriting.accept()
  expect(view.state.doc.toString()).toBe('Synced from the phone. Notes. A heron waits. The end.')
  view.destroy()
})
test('a rewrite taken after its note was locked and opened again replaces its words', async () => {
  const live = new SharedDoc('Notes. A heron stands still. The end.')
  const view = viewOf(live.text.toString(), 7, 28)
  live.join(view)
  await rewritten(view, 'A heron waits.')
  live.leave(view)
  view.destroy()
  rewriting.accept()
  expect([live.text.toString(), rewriting.chosen]).toEqual(['Notes. A heron waits. The end.', null])
})
test('a rewrite whose words are gone from the note replaces nothing, and says so', async () => {
  const view = viewOf('Notes. A heron stands still. The end.', 7, 28)
  await rewritten(view, 'A heron waits.')
  view.dispatch({ changes: { from: 7, to: 28, insert: 'An egret flew off.' } })
  rewriting.accept()
  expect(view.state.doc.toString()).toBe('Notes. An egret flew off. The end.')
  expect(rewriting.chosen).not.toBeNull()
  expect(rewriting.now?.trouble).toContain('no longer in the note')
  rewriting.close()
  view.destroy()
})
test('a rewrite still being written for other words is not offered for these', () => {
  const view = viewOf('Notes. A heron stands still. The end.', 7, 28)
  rewriting.show(view)
  rewriting.run('shorter')
  completed.stream('A heron')
  view.dispatch({ selection: { anchor: 0, head: 6 } })
  rewriting.show(view)
  completed.stream(' waits.')
  expect([rewriting.chosen?.text, rewriting.now]).toEqual(['Notes.', null])
  rewriting.close()
  view.destroy()
})
test('a rewrite in a note shut to agents asks nothing of the model, and says why', () => {
  const view = viewOf('Notes. A heron stands still. The end.', 7, 28)
  const live = new SharedDoc(view.state.doc.toString())
  live.join(view)
  diary.live = live
  completed.count = 0
  rewriting.show(view)
  rewriting.run('shorter')
  expect(completed.count).toBe(0)
  expect(rewriting.now?.is).not.toBe('running')
  expect(rewriting.now?.trouble).toContain('Let agents read')
  rewriting.close()
  view.destroy()
})
