import { flushSync, mount, unmount } from 'svelte'
import { afterEach, expect, test } from 'vitest'
import CanvasFind from '../../src/lib/canvas/src/CanvasFind.svelte'
import { emptyCanvas } from '@orden/markdown/canvas'

let close: (() => void) | undefined
afterEach(() => {
  close?.()
  close = undefined
  document.body.replaceChildren()
})
const canvas = {
  ...emptyCanvas(),
  nodes: ['a', 'b', 'c'].map((id, at) => ({
    id,
    type: 'text' as const,
    x: 0,
    y: at * 100,
    width: 250,
    height: 60,
    text: `invoice ${id}`,
  })),
}
function opened(): { picked: string[]; field: HTMLInputElement; count: () => string } {
  const picked: string[] = []
  const target = document.createElement('div')
  document.body.append(target)
  const shown = mount(CanvasFind, {
    target,
    props: { canvas, onpick: (id: string) => picked.push(id), onclose: () => undefined },
  })
  close = () => void unmount(shown, { outro: false })
  flushSync()
  const field = target.querySelector<HTMLInputElement>('input')
  if (!field) throw new Error('no find field')
  field.value = 'invoice'
  field.dispatchEvent(new Event('input', { bubbles: true }))
  flushSync()
  return { picked, field, count: () => target.querySelector('.tally')?.textContent ?? '' }
}
function enter(field: HTMLInputElement, shiftKey = false) {
  field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey, bubbles: true }))
  flushSync()
}
test('the first Enter goes to the first card found, and the next ones on in turn', () => {
  const { picked, field, count } = opened()
  enter(field)
  expect(picked).toEqual(['a'])
  expect(count()).toBe('1 of 3')
  enter(field)
  enter(field)
  enter(field)
  expect(picked).toEqual(['a', 'b', 'c', 'a'])
})
test('the first Shift+Enter goes to the last card found', () => {
  const { picked, field, count } = opened()
  enter(field, true)
  expect(picked).toEqual(['c'])
  expect(count()).toBe('3 of 3')
})
test('words a card breaks across two lines are found as the card shows them', async () => {
  const { matches } = await import('../../src/lib/canvas/src/find')
  const card = {
    id: 'two',
    type: 'text' as const,
    x: 0,
    y: 0,
    width: 250,
    height: 60,
    text: 'pay the\ninvoice   today',
  }
  const found = matches({ ...canvas, nodes: [card] }, 'the invoice today')
  expect(found).toEqual([{ id: 'two' }])
})
test('Ctrl+F in the find field chooses its word and goes no further', () => {
  const { field } = opened()
  field.setSelectionRange(3, 3)
  const event = new KeyboardEvent('keydown', {
    key: 'f',
    ctrlKey: true,
    bubbles: true,
    cancelable: true,
  })
  field.dispatchEvent(event)
  expect(event.defaultPrevented).toBe(true)
  expect([field.selectionStart, field.selectionEnd]).toEqual([0, 'invoice'.length])
})
test('Shift+Enter steps back, Escape closes, and a canvas offers no highlight toggle it cannot show', () => {
  const closed: string[] = []
  const target = document.createElement('div')
  document.body.append(target)
  const picked: string[] = []
  const shown = mount(CanvasFind, {
    target,
    props: { canvas, onpick: (id: string) => picked.push(id), onclose: () => closed.push('closed') },
  })
  close = () => void unmount(shown, { outro: false })
  flushSync()
  const field = target.querySelector<HTMLInputElement>('input')
  if (!field) throw new Error('no find field')
  field.value = 'invoice'
  field.dispatchEvent(new Event('input', { bubbles: true }))
  flushSync()
  enter(field)
  enter(field)
  enter(field, true)
  expect(picked).toEqual(['a', 'b', 'a'])
  expect(target.querySelector('button[aria-label="Highlight all"]')).toBeNull()
  field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
  expect(closed).toEqual(['closed'])
})
