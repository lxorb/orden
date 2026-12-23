import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { JSDOM } from 'jsdom'
import { expect, test } from 'vitest'

const script = readFileSync(join(import.meta.dirname, '../src-tauri/crates/web/src/page_drag.js'), 'utf8')
class Transfer {
  kept = new Map<string, string>()
  get types() {
    return [...this.kept.keys()]
  }
  setData(type: string, value: string) {
    this.kept.set(type, value)
  }
  getData(type: string) {
    return this.kept.get(type) ?? ''
  }
}
function page() {
  const dom = new JSDOM(
    `<div id="row" draggable="true"><b id="inner"></b><iframe></iframe></div><div id="other" draggable="true"></div>
     <div id="folder"></div><input id="field"><div id="note" contenteditable="true"></div>`,
    { runScripts: 'outside-only' },
  )
  const inside = dom.window as unknown as Window & typeof globalThis
  const { document } = inside
  class Drag extends inside.MouseEvent {
    dataTransfer: unknown
    native = false
    constructor(type: string, init: MouseEventInit & { dataTransfer?: unknown }) {
      super(type, init)
      this.dataTransfer = init.dataTransfer
    }
  }
  class Pointer extends inside.MouseEvent {
    pointerId: number
    constructor(type: string, init: MouseEventInit & { pointerId?: number }) {
      super(type, init)
      this.pointerId = init.pointerId ?? 0
    }
  }
  let under: Element | null = null
  let live = false
  Object.assign(inside, {
    DragEvent: Drag,
    PointerEvent: Pointer,
    DataTransfer: Transfer,
    setInterval: () => (live = true),
    clearInterval: () => (live = false),
  })
  document.elementFromPoint = () => under
  inside.eval(script.replaceAll('!event.isTrusted', '!event.native'))
  const heard: string[] = []
  for (const type of ['dragstart', 'drop', 'dragend'])
    inside.addEventListener(type, (event) => heard.push(`${type} ${(event.target as Element).id}`))
  const byId = (id: string) => document.getElementById(id)!
  byId('folder').addEventListener('dragover', (event) => {
    event.preventDefault()
    ;(event as unknown as { dataTransfer: { dropEffect: string } }).dataTransfer.dropEffect = 'move'
  })
  for (const id of ['row', 'other'])
    byId(id).addEventListener('dragstart', (event) => {
      ;(event as unknown as { dataTransfer: { effectAllowed: string } }).dataTransfer.effectAllowed = 'copyMove'
    })
  const at = { bubbles: true, cancelable: true, clientX: 20, clientY: 20 }
  const pointer = (type: string, init: MouseEventInit & { pointerId?: number } = {}) => {
    const event = new Pointer(type, { ...at, buttons: type === 'pointerup' ? 0 : 1, ...init })
    byId('row').dispatchEvent(event)
    return event
  }
  const start = (id: string, words = '') => {
    const dataTransfer = new Transfer()
    if (words) dataTransfer.setData('text/plain', words)
    const event = new Drag('dragstart', { ...at, clientX: 10, dataTransfer })
    event.native = true
    byId(id).dispatchEvent(event)
  }
  const over = (id: string) => {
    under = byId(id)
    pointer('pointermove')
  }
  return { inside, document, heard, byId, pointer, start, over, live: () => live }
}
type Page = ReturnType<typeof page>
function dragged(words = '', over = 'folder') {
  const it = page()
  it.start('row', words)
  it.over(over)
  return it
}

test.each([
  ['a row', '', 'folder', true],
  ['a row', '', 'other', false],
  ['words', 'some words', 'note', true],
  ['words', 'some words', 'field', false],
])('%s ("%s") let go over the %s lands: %s', (_, words, over, lands) => {
  const it = dragged(words, over)
  it.pointer('pointerup')
  expect(it.heard).toEqual(['dragstart row', ...(lands ? [`drop ${over}`] : []), 'dragend row'])
  expect(it.live()).toBe(false)
})
test.each<[string, (it: Page) => void]>([
  [
    'the window loses the focus',
    (it) => {
      it.document.hasFocus = () => false
      it.inside.dispatchEvent(new it.inside.Event('blur'))
    },
  ],
  [
    'the page is hidden',
    (it) => {
      Object.defineProperty(it.document, 'visibilityState', { value: 'hidden' })
      it.document.dispatchEvent(new it.inside.Event('visibilitychange'))
    },
  ],
  ['a new press comes', (it) => it.pointer('pointerdown')],
  ['the button is let go far from where the drag was', (it) => it.pointer('pointerup', { clientX: 400 })],
  ['another button is let go with none down', (it) => it.pointer('pointerup', { button: 2 })],
  ['the pointer moves with the button no longer down', (it) => it.pointer('pointermove', { buttons: 2 })],
  ['another drag starts', (it) => it.start('other')],
])('a drag that lost its pointer never lands: it ends when %s', (_, lose) => {
  const it = dragged()
  lose(it)
  expect(it.heard).toContain('dragend row')
  it.over('folder')
  it.pointer('pointerup')
  expect(it.heard.filter((one) => one === 'dragend row')).toHaveLength(1)
  if (!it.heard.includes('dragstart other')) expect(it.heard.join()).not.toContain('drop')
})
test('a drag goes on while the focus moves in the page or another button is let go', () => {
  const it = dragged()
  it.byId('field').dispatchEvent(new it.inside.FocusEvent('blur'))
  it.pointer('pointerup', { button: 2, buttons: 1 })
  expect(it.live()).toBe(true)
  expect(it.heard).toEqual(['dragstart row'])
})
test('a press held on the row is cancelled by its own id, and what is carried holds no id, frame or player', () => {
  const it = page()
  const cancelled: number[] = []
  it.byId('row').addEventListener('pointercancel', (event) => cancelled.push(event.pointerId))
  it.pointer('pointerdown', { pointerId: 7 })
  it.start('row')
  expect(cancelled).toEqual([7])
  const carried = it.document.documentElement.lastElementChild
  expect(carried?.id).toBe('')
  expect(carried?.querySelectorAll('[id], iframe, video')).toHaveLength(0)
})
