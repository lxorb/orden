import { flushSync } from 'svelte'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { menu } from '../../ui-kit/src/api'
import { draw, panel, press, you } from '../test/stage.svelte'

vi.mock('../../ai-chat/src/store/chat.svelte', async () => ({ chat: (await import('../test/stage.svelte')).panel }))
const Answer = (await import('./Answer.svelte')).default
const PartRow = (await import('./PartRow.svelte')).default
const Conversation = (await import('./Conversation.svelte')).default
const copies = () => !document.body.dispatchEvent(new Event('copy', { bubbles: true, cancelable: true }))
const DOT = { mime: 'image/png', data: 'iVBORw0KGgo=' }
const DOT_SRC = `data:${DOT.mime};base64,${DOT.data}`
const large = () => document.querySelector<HTMLImageElement>('.lightbox img')
async function opens(small: HTMLElement | null | undefined, alt?: string) {
  small?.click()
  await vi.waitFor(() => expect(large()?.getAttribute('src')).toBe(DOT_SRC))
  if (alt) expect(large()?.alt).toBe(alt)
  large()?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
  expect(menu.items.map((one) => one?.label)).toEqual(['Copy picture'])
  menu.hide()
  expect(copies()).toBe(true)
  const field = document.body.appendChild(document.createElement('input'))
  field.dataset.hung = ''
  field.focus()
  expect(copies()).toBe(false)
  field.remove()
  press(document.body, 'Escape')
  await vi.waitFor(() => expect(large()).toBeNull())
}
afterEach(() => {
  for (const one of document.querySelectorAll('.lightbox')) one.remove()
})
describe('a picture in an AI chat opens large in the lightbox pictures in notes use (lxorb/orden-issues#2010)', () => {
  test('one the model answered with, finished or still coming', async () => {
    for (const live of [false, true]) {
      const { target } = draw(Answer, { html: `<p><img src="${DOT_SRC}" alt="A heron"></p>`, live })
      await opens(target.querySelector<HTMLElement>('.words img'), 'A heron')
    }
  })
  test('one a tool gave back, shown when its step is opened', async () => {
    const result = { text: '', images: [DOT], error: false }
    const part = { kind: 'tool', id: 't1', verb: 'screenshot', args: {}, state: 'ok', result }
    const { target } = draw(PartRow, { part })
    expect(target.querySelector('.shot')).toBeNull()
    target.querySelector('button')?.click()
    flushSync()
    await opens(target.querySelector<HTMLElement>('.shot'))
  })
  test('one the reader sent, beside the name of a note sent with it', async () => {
    panel.turns = [
      you('u1', 'What bird?', [
        { label: 'heron.png', image: DOT },
        { label: 'Birds.md', text: 'x' },
      ]),
    ]
    const { target, texts } = draw(Conversation, { ready: true })
    expect(texts('.attached span')).toEqual(['Birds'])
    await opens(target.querySelector<HTMLElement>('.attached .shot'), 'heron.png')
  })
})
test('a message of a picture alone has no empty bubble, sent or on its way, and names one that cannot be drawn (lxorb/orden-issues#1742)', () => {
  const attachments = [{ label: 'image.png', image: DOT }]
  panel.head = { id: 'c1', parent: null, kept: true }
  panel.turns = [you('u1', '', attachments)]
  panel.pending = { c1: { text: '', attachments } }
  const { target, texts } = draw(Conversation, { ready: true })
  expect(target.querySelectorAll('.said .shot img')).toHaveLength(2)
  expect(target.querySelector('.is-pending .shot')).not.toBeNull()
  expect(target.querySelector('.bubble')).toBeNull()
  for (const one of target.querySelectorAll('.shot img')) one.dispatchEvent(new Event('error'))
  flushSync()
  expect(target.querySelector('.shot')).toBeNull()
  expect(texts('.went span')).toEqual(['image.png', 'image.png'])
})
