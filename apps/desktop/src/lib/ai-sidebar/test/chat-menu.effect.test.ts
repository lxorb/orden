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
test('a chat has one menu wherever it is listed, by right click, long press and button (lxorb/orden-issues#3347)', async () => {
  for (const listing of [false, true]) {
    const { target, button, close } = shown({ listing })
    const row = target.querySelector('.row')
    expect(pressed(row)).toEqual(all)
    button('More')?.click()
    expect(offered()).toEqual(listing ? all : [])
    const touches = [{ clientX: 4, clientY: 4 }]
    row?.dispatchEvent(Object.assign(new Event('touchstart', { bubbles: true }), { touches }))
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
