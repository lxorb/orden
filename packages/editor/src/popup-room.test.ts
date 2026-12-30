// @vitest-environment jsdom
import { StateEffect } from '@codemirror/state'
import { type Rect, showTooltip } from '@codemirror/view'
import { afterEach, expect, test, vi } from 'vitest'
import { createEditor } from './editor'

const root = document.documentElement
afterEach(() => root.removeAttribute('style'))
async function spaceGiven(covered: number): Promise<Rect> {
  const view = createEditor({ parent: document.body, doc: '[[Alph', coveredBelow: () => covered })
  vi.spyOn(view.scrollDOM, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 72, 320, 285))
  vi.spyOn(view, 'coordsAtPos').mockReturnValue({ left: 90, right: 90, top: 280, bottom: 300 })
  const given = await new Promise<Rect>((positioned) => {
    const tooltip = { pos: 0, clip: false, create: () => ({ dom: document.createElement('div'), positioned }) }
    view.dispatch({ effects: StateEffect.appendConfig.of(showTooltip.of(tooltip)) })
  })
  view.destroy()
  return given
}
test('a popup of an editor inside a field stands clear of the whole field', async () => {
  const field = document.createElement('div')
  field.className = 'orden-field'
  document.body.append(field)
  vi.spyOn(field, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 200, 320, 60))
  const view = createEditor({ parent: field, doc: '/' })
  vi.spyOn(view.scrollDOM, 'getBoundingClientRect').mockReturnValue(new DOMRect(40, 210, 200, 40))
  vi.spyOn(view, 'coordsAtPos').mockReturnValue({ left: 90, right: 90, top: 220, bottom: 240 })
  const dom = document.createElement('div')
  await new Promise<Rect>((positioned) => {
    const tooltip = { pos: 0, clip: false, create: () => ({ dom, positioned }) }
    view.dispatch({ effects: StateEffect.appendConfig.of(showTooltip.of(tooltip)) })
  })
  expect(dom.style.top).toBe('264px')
  view.destroy()
  field.remove()
})
test('a popup of the editor stands between the status bar and what covers the note', async () => {
  for (const [name, taken] of Object.entries({ '--inset-top': 24, '--inset-bottom': 20, '--keyboard': 283 })) {
    root.style.setProperty(name, `${String(taken)}px`)
  }
  expect(await spaceGiven(49)).toMatchObject({ top: 24, bottom: 357 - 49 })
  expect(await spaceGiven(0)).toMatchObject({ top: 24, bottom: innerHeight - 283 })
  root.style.setProperty('--keyboard', '0px')
  expect(await spaceGiven(0)).toMatchObject({ bottom: innerHeight - 20 })
})
