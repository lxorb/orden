import { flushSync, mount, unmount } from 'svelte'
import { expect, test } from 'vitest'
import { firstScreen } from '../../first-screen/src/api'
import { workspace } from '../../workspace/src/api'
import { FirstScreen } from './api'

const press = (key: string) => {
  document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
  flushSync()
}
test.each([
  { reads: false, words: 'hithere', what: 'go into the note, though the picture went first' },
  { reads: true, words: 'there', what: 'leave a note alone that is only read' },
])('words typed before the editor is there $what', async ({ reads, words }) => {
  const drawn = mount(FirstScreen, { target: document.body })
  firstScreen.showing = {
    ...{ build: '', path: null, words: '', area: { width: 0, height: 0 }, levels: [], shift: 0, inset: 0 },
    ...{ box: { left: 0, top: 0, width: 0, height: 0 }, anchor: 0, at: 0, lines: '', css: '', look: {} },
  }
  flushSync()
  press('h')
  firstScreen.drop()
  press('i')
  const tab = workspace.openUnsaved('note', 'there', 'Untitled')
  tab.note.reads = reads
  flushSync()
  expect(tab.note.latest).toBe(words)
  expect(firstScreen.typed).toBeNull()
  workspace.close(tab.id, false)
  await unmount(drawn)
})
