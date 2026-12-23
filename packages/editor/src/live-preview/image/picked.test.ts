// @vitest-environment jsdom
import type { EditorView } from '@codemirror/view'
import { expect, test } from 'vitest'
import '@orden/markdown/eager'
import { noteView, shown } from '../../../test/notes'

function drawn(note: string): { view: EditorView; frame: HTMLElement } {
  const view = noteView(note)
  const frame = view.contentDOM.querySelector<HTMLElement>('.orden-image-frame')
  if (!frame) throw new Error('no picture drawn')
  return { view, frame }
}
function press(frame: HTMLElement, pointerType: string, steps: [type: string, clientY: number][]) {
  for (const [type, clientY] of steps) {
    const event = new MouseEvent(type, { button: 0, bubbles: true, cancelable: true, clientX: 40, clientY })
    Object.defineProperties(event, { pointerType: { value: pointerType }, pointerId: { value: 7 } })
    frame.dispatchEvent(event)
  }
}
const picked = (view: EditorView) => view.dom.classList.contains('orden-picture-picked')
test.each(['‸![](cat.png)', '![](cat.png)‸', '‸![[cat.png]]', '![[cat.png]]‸', '![A cat](cat.png)\n\nend‸'])(
  'the picture of %j is drawn, picked whole as the button goes down, and let go as the caret leaves',
  (note) => {
    const { view, frame } = drawn(note)
    expect(picked(view)).toBe(false)
    press(frame, 'mouse', [['pointerdown', 100]])
    expect(shown(view.state)).toBe(note.replace('‸', '').replace(/^.*/, '«$&»'))
    expect(picked(view)).toBe(true)
    view.dispatch({ selection: { anchor: 0 } })
    expect(picked(view)).toBe(false)
  },
)
test.each<[string, boolean, [string, number][]]>([
  [
    'scrolling over it',
    false,
    [
      ['pointerdown', 100],
      ['pointermove', 80],
      ['pointermove', 40],
      ['pointerup', 40],
    ],
  ],
  [
    'a scroll the browser takes over',
    false,
    [
      ['pointerdown', 100],
      ['pointercancel', 100],
      ['pointerup', 100],
    ],
  ],
  ['resting on it', false, [['pointerdown', 100]]],
  [
    'a tap',
    true,
    [
      ['pointerdown', 100],
      ['pointermove', 102],
      ['pointerup', 102],
    ],
  ],
])('a finger on a picture: %s picks it: %s', (_, wanted, steps) => {
  const { view, frame } = drawn('![A cat](cat.png)\n\nend‸')
  press(frame, 'touch', steps)
  expect(picked(view)).toBe(wanted)
})
