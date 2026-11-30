import type { Message, Who } from '@orden/chats'
import { describe, expect, test } from 'vitest'
import { messageOf } from '../test-account'
import { atBottom, glides, ownSent, type Pin, staysStuck } from './scroll'
import { type Item, rowsOf } from './rows'

const EMIL: Who = 'user:emil'
const MIA: Who = 'user:mia'
const START = Date.UTC(2026, 9, 2, 9, 0)
const said = (seq: number, author: Who, more: Partial<Message> = {}) =>
  messageOf(seq, { id: `m${seq}`, at: START + seq * 1000, author, ...more })
function rows(messages: Message[], outbox: Message[] = []): Item[] {
  return rowsOf({
    messages,
    outbox,
    me: EMIL,
    readAtOpen: null,
    dayOf: (at) => new Date(at).toISOString().slice(0, 10),
  })
}
describe('scrolling', () => {
  test('the reader is at the bottom within a few pixels of it', () => {
    expect(atBottom({ scrollTop: 596, clientHeight: 400, scrollHeight: 1000 })).toBe(true)
    expect(atBottom({ scrollTop: 590, clientHeight: 400, scrollHeight: 1000 })).toBe(false)
  })
  test('the way to the newest glides only over a few screens, and jumps further', () => {
    expect(glides(900, 400)).toBe(true)
    expect(glides(1200, 400)).toBe(true)
    expect(glides(1201, 400)).toBe(false)
    expect(glides(0, 400)).toBe(false)
  })
})
describe('staying at the bottom (lxorb/orden-issues#1952)', () => {
  const box = (scrollTop: number, scrollHeight: number) => ({ scrollTop, clientHeight: 400, scrollHeight })
  const pin = (more: Partial<Pin> = {}): Pin => ({ stuck: true, at: 600, when: 1000, felt: 0, ...more })
  test('rows drawn taller than estimated under a stuck view do not let go of the bottom', () => {
    expect(staysStuck(box(600, 1062), pin())).toBe(true)
  })
  test('rows drawn shorter for a moment pull the view up a little, and that does not let go either', () => {
    expect(staysStuck(box(542, 1062), pin())).toBe(true)
  })
  test('the reader scrolling up lets go at once, by wheel, touch, key or press, however little', () => {
    expect(staysStuck(box(542, 1062), pin({ felt: 1010 }))).toBe(false)
    expect(staysStuck(box(590, 1062), pin({ felt: 1500 }))).toBe(false)
  })
  test('a jump far up lets go, whatever moved it', () => {
    expect(staysStuck(box(0, 1062), pin())).toBe(false)
    expect(staysStuck(box(399, 1062), pin())).toBe(false)
  })
  test('a view that was not stuck does not become stuck above the bottom', () => {
    expect(staysStuck(box(600, 1062), pin({ stuck: false }))).toBe(false)
    expect(staysStuck(box(996, 1400), pin({ stuck: false }))).toBe(true)
  })
})
describe('optimistic sends', () => {
  const placed = [said(1, MIA), said(2, EMIL)]
  test('a post of mine shows at once as a pending row at the end, and the list follows it', () => {
    const before = rows(placed)
    const after = rows(placed, [said(3, EMIL, { id: 'local' })])
    const last = after.at(-1)
    expect(last?.kind === 'message' && last.pending && last.key).toBe('local')
    expect(ownSent(before, after, EMIL)).toBe('local')
  })
  test('the same pending row a second time, or someone else’s message, does not pull the reader down', () => {
    const sending = rows(placed, [said(3, EMIL, { id: 'local' })])
    expect(ownSent(sending, rows(placed, [said(3, EMIL, { id: 'local' })]), EMIL)).toBeNull()
    expect(ownSent(rows(placed), rows([...placed, said(3, MIA)]), EMIL)).toBeNull()
    expect(ownSent(rows(placed), rows(placed, [said(3, EMIL)]), null)).toBeNull()
  })
  test('a pending row that lands keeps its key, so the row stays where it is drawn', () => {
    const sending = rows(placed, [said(3, EMIL, { id: 'local' })])
    const landed = rows([...placed, said(3, EMIL, { id: 'local' })])
    const keys = (items: Item[]) => items.map((item) => item.key)
    expect(keys(landed)).toEqual(keys(sending))
    const at = (items: Item[]) => items.find((item) => item.key === 'local')
    const pending = at(sending)
    const done = at(landed)
    expect(pending?.kind === 'message' && pending.head).toBe(done?.kind === 'message' && done.head)
    expect(ownSent(sending, landed, EMIL)).toBeNull()
  })
})
