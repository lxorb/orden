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
  expect(tab.note.text).toBe(words)
  expect(firstScreen.typed).toBeNull()
  workspace.close(tab.id, false)
  await unmount(drawn)
})
test('words typed once the space is changed are not for the note of the space before it', async () => {
  const drawn = mount(FirstScreen, { target: document.body })
  workspace.changeSpaces(() => [
    { id: 's', name: 'Space', root: '/space' },
    { id: 'away', name: 'Away', root: '/away' },
  ])
  workspace.activeSpaceId = 's'
  firstScreen.typed = { path: '/space/Here.md', words: '' }
  flushSync()
  press('h')
  workspace.activeSpaceId = 'away'
  press('i')
  expect(firstScreen.typed.words).toBe('h')
  firstScreen.typed = null
  firstScreen.left = false
  await unmount(drawn)
})
