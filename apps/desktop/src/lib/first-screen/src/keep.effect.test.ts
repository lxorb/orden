import { flushSync } from 'svelte'
import { expect, test, vi } from 'vitest'
import { settleUp } from '../../parting/src/api'
import { keepFirstScreens } from './api'

const held = vi.hoisted(() => ({ view: {} }))
vi.mock('@orden/editor', () => ({ documentOf: () => 'live' }))
vi.mock('../../panes/src/api', () => ({ views: { of: () => held.view } }))

test('the screen of the note in front is kept when the app goes, not lost inside the wait', async () => {
  document.body.innerHTML =
    '<div class="panes"><div><div class="cm-editor"><div class="cm-scroller"><div class="cm-content"><div class="cm-line">Plan</div></div></div></div></div></div>'
  Object.defineProperty(document, 'adoptedStyleSheets', { value: [], configurable: true })
  const box = { top: 0, bottom: 400, left: 0, right: 600, width: 600, height: 400, x: 0, y: 0 }
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ ...box, toJSON: () => box })
  const at = (name: string) => document.querySelector(name) ?? document.body
  held.view = {
    dom: at('.cm-editor'),
    scrollDOM: at('.cm-scroller'),
    contentDOM: at('.cm-content'),
    state: { doc: { length: 4, toString: () => 'Plan' } },
    lineBlockAtHeight: () => ({ from: 0, top: 0 }),
    documentTop: 0,
  }
  const shown = {
    active: { kind: 'note', reading: false, path: '/s/Plan.md', note: { live: 'live' } },
    panes: { frame: { kind: 'pane', stacked: false }, focusedId: 'p' },
  }
  await keepFirstScreens(shown as unknown as Parameters<typeof keepFirstScreens>[0])
  flushSync()
  expect(localStorage.getItem('orden:first-screen')).toBeNull()
  settleUp()
  expect((JSON.parse(localStorage.getItem('orden:first-screen') ?? '{}') as { path?: string }).path).toBe('/s/Plan.md')
})
