import { flushSync } from 'svelte'
import { beforeEach, expect, test, vi } from 'vitest'
import { ai } from '../../ai-providers/src/api'
import { menu } from '../../ui-kit/src/api'
import { workspace } from '../../workspace/src/api'
import { loadChatPanel } from '../src/api'
import { draw, listed, model, panel, you } from './stage.svelte'

vi.mock('../../ai-chat/src/late', () => ({ chat: panel }))
const ChatPanel = (await loadChatPanel()).default
const heron = listed('Heron', 3)
const helper = listed('Helper', 2, { parent: 'Heron' })
const all = ['Rename', 'Pin', 'Follow', 'Branch', 'Save as a note', 'Open in new tab', 'Archive', 'Delete']
const without = (label: string) => all.filter((one) => one !== label)
beforeEach(() => {
  vi.spyOn(ai, 'providerFor').mockReturnValue(panel.provider as never)
  menu.items = []
  panel.heads = [heron]
  panel.every = [heron, helper]
})
function shown(more: object, props: object = {}) {
  Object.assign(panel, more)
  return draw(ChatPanel as never, props)
}
const opened = (one: object) => ({
  head: { mode: 'approve', effort: 'auto', usage: {}, ...one, kept: true },
  turns: [you('u1', 'Where?'), model('m1')],
})
function offered(): string[] {
  const rows = menu.open ? menu.items.flatMap((one) => (one ? [one.disabled ? `(${one.label})` : one.label] : [])) : []
  menu.hide()
  return rows
}
function pressed(node: Element | null | undefined): string[] {
  node?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
  return offered()
}
function touched(node: Element | null | undefined, type: 'touchstart' | 'touchend'): boolean {
  const touches = type === 'touchstart' ? [{ clientX: 4, clientY: 4 }] : []
  return !!node?.dispatchEvent(Object.assign(new Event(type, { bubbles: true, cancelable: true }), { touches }))
}
test('a chat has one menu wherever it is listed, by right click, long press and button (lxorb/orden-issues#3347)', async () => {
  for (const listing of [false, true]) {
    const { target, button, close } = shown({ listing })
    const row = target.querySelector('.row')
    expect(pressed(row)).toEqual(all)
    button('More')?.click()
    expect(offered()).toEqual(listing ? all : [])
    touched(row, 'touchstart')
    await vi.waitFor(() => expect(menu.open).toBe(true))
    expect(offered()).toEqual(all)
    close()
  }
  const side = shown({ listing: false, ...opened(heron) })
  expect(pressed(side.target.querySelector('.title'))).toEqual(all)
  side.button('Heron')?.click()
  expect(offered()).toEqual(all)
  side.close()
  const wide = shown({ host: 'tab', ...opened(heron) }, { wide: true })
  expect(pressed(wide.target.querySelector('.title'))).toEqual(without('Open in new tab'))
})
test('a helper chat has it without the pin of a list it is not in, and so has the way back to the chat above', () => {
  const { target } = shown(opened(helper))
  expect(pressed(target.querySelector('.title'))).toEqual(without('Pin'))
  expect(pressed(target.querySelector('.up'))).toEqual(all)
})
test('a chat held down gets its menu though its lists and the answer are drawn anew meanwhile, and does not open as the finger lifts', async () => {
  const { target } = shown(opened(helper))
  const row = target.querySelector('.up')
  const redraw = () => {
    panel.every = panel.every.map((one) => ({ ...(one as object) }))
    panel.head = { ...panel.head }
    flushSync()
  }
  touched(row, 'touchstart')
  await vi.waitFor(() => {
    redraw()
    expect(menu.open).toBe(true)
  })
  redraw()
  expect(touched(row, 'touchend')).toBe(false)
})
test('an open chat of no space, so in no list, has its menu in its title', () => {
  const { target } = shown({ heads: [], every: [], ...opened(heron) })
  expect(pressed(target.querySelector('.title'))).toEqual(without('Pin'))
})
test('says what a chat is, and offers no branch from an answer not yet written', () => {
  const kept = { ...heron, pinned: 1, archived: true }
  const { target } = shown({ heads: [kept], every: [kept], answers: () => true, ...opened(kept) })
  const rows = pressed(target.querySelector('.title'))
  expect([rows[1], rows[3], rows[6]]).toEqual(['Unpin', '(Branch)', 'Unarchive'])
})
test('Open in new tab in a list opens the chat it was pressed on', () => {
  const opening = vi.spyOn(workspace, 'openChat').mockReturnValue('tab')
  const { target } = shown({})
  target.querySelector('.row')?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
  menu.items.find((one) => one?.label === 'Open in new tab')?.run()
  expect(opening).toHaveBeenCalledWith('Heron', 'Heron')
})
