import { describe, expect, test } from 'vitest'
import { Awareness } from 'y-protocols/awareness'
import { awarenessUpdate, receive, TEXT } from '@orden/rooms'
import * as Y from 'yjs'
import { peersIn, relative } from './peers'

type Who = Record<string, unknown>
class End {
  readonly doc = new Y.Doc()
  readonly awareness = new Awareness(this.doc)
  readonly text = this.doc.getText(TEXT)
  constructor(room?: End) {
    if (room) Y.applyUpdate(this.doc, Y.encodeStateAsUpdate(room.doc))
    else this.text.insert(0, 'one\ntwo\n')
  }
  says(who: unknown, caret?: unknown) {
    this.awareness.setLocalState({ who, ...(caret === undefined ? {} : { caret }) })
    return this
  }
  caret(anchor = 0, head = anchor) {
    return { anchor: relative(this.text, anchor), head: relative(this.text, head) }
  }
  sees(...others: End[]) {
    for (const one of others) {
      receive(awarenessUpdate(one.awareness, [one.doc.clientID]), this.doc, this.awareness, 'room')
    }
    return this.peers()
  }
  peers(scheme: 'dark' | 'light' = 'dark') {
    return peersIn(this.awareness, this.doc, scheme, { moving: (here) => [...here] })
  }
}
function names(mine: Who, ...others: Who[]) {
  const here = new End().says(mine)
  const { carets } = here.sees(...others.map((who) => new End(here).says(who, here.caret())))
  return carets.map(({ name }) => name).sort()
}
describe('who else is in a note', () => {
  test('is somebody who said who they are, before any caret, and never the device asking', () => {
    const here = new End().says({ name: 'Mac', accent: 'blue' })
    expect(here.peers()).toEqual({ carets: [], people: [] })
    expect(here.sees(new End(here).says({ name: 'Phone', accent: 'blue', person: 'Ada' }))).toMatchObject({
      carets: [],
      people: [{ name: 'Ada' }],
    })
  })
  test('has a caret in the shade the scheme needs, which moves along when words are written above it', () => {
    const here = new End()
    const there = new End(here)
    there.says({ name: 'Android', accent: 'teal' }, there.caret(4, 7))
    const caret = { id: there.doc.clientID, name: 'Android', anchor: 4, head: 7, colour: '#33c7ba' }
    expect(here.sees(there).carets).toMatchObject([caret])
    expect(here.peers('light').carets[0]?.colour).toBe('#0d7d73')
    here.text.insert(0, 'nought\n')
    expect(here.peers().carets).toMatchObject([{ anchor: 11, head: 14 }])
  })
})
describe('what a caret is labelled with', () => {
  const emil = { name: 'Windows', accent: 'blue', person: 'Emil' }
  const ada = { name: 'Android', accent: 'teal', person: 'Ada' }
  const other = { name: 'Mac', accent: 'rose' }
  test.each([
    ['the device, among one person’s machines', emil, [{ ...other, person: 'Emil' }], ['Mac']],
    ['the person, once two are in the note', emil, [ada], ['Ada']],
    ['the person for the reader’s own other machine too', emil, [ada, { ...other, person: 'Emil' }], ['Ada', 'Emil']],
    ['the device in a signed-out room', other, [{ name: 'Firefox', accent: 'teal' }], ['Firefox']],
    ['the device for whoever sent no person', emil, [ada, other], ['Ada', 'Mac']],
  ])('is %s', (_what, mine, others, shown) => {
    expect(names(mine, ...others)).toEqual(shown)
  })
  test('is a label rather than a paragraph', () => {
    expect(names(emil, { name: 'x'.repeat(5000), accent: 'blue' })[0]?.length).toBeLessThan(100)
  })
})
describe('what nothing in this app would have sent', () => {
  test.each([
    ['nothing readable', { anchor: null, head: { item: 5 } }],
    [
      'a place that cannot exist',
      { anchor: { item: { client: 1, clock: 0 } }, head: { item: { client: 1, clock: -1 } } },
    ],
  ])('leaves a peer and no caret, for a caret at %s', (_what, caret) => {
    const here = new End()
    expect(here.sees(new End(here).says({ name: 'Mac', accent: 'blue', person: 'Ada' }, caret))).toMatchObject({
      carets: [],
      people: [{ name: 'Ada' }],
    })
  })
  test('is nobody, for a presence that says no name', () => {
    const here = new End()
    expect(here.sees(new End(here).says('Mac'), new End(here).says(undefined)).people).toEqual([])
  })
})
describe('the faces of who else is in a note', () => {
  const FACE = 'f'.repeat(64)
  const emil = { name: 'Windows', accent: 'red', person: 'Emil', id: 'u-emil' }
  function heard(who: Who) {
    const here = new End().says(emil)
    return here.sees(new End(here).says(who, here.caret()))
  }
  test('are another person’s, with their picture and their account, whatever tint an older build sends', () => {
    const found = heard({ name: 'Mac', accent: 'blue', person: 'Lucile', id: 'u-lucile', face: FACE, tint: 'teal' })
    expect(found.people).toEqual([{ key: 'u-lucile', name: 'Lucile', avatar: { s: FACE, l: FACE } }])
    expect(found.carets[0]).toMatchObject({ name: 'Lucile', face: `https://orden.so/i/${FACE}.webp` })
  })
  test('are never this account’s own other devices, whose carets are named by the device', () => {
    const found = heard({ ...emil, name: 'Phone', face: FACE })
    expect(found.people).toEqual([])
    expect(found.carets[0]).toMatchObject({ name: 'Phone', face: undefined })
  })
  test('take nothing for a face that is not a hash', () => {
    const found = heard({ name: 'Mac', accent: 'blue', person: 'Mia', id: 'u-mia', face: 'javascript:alert(1)' })
    expect(found.people[0]?.avatar).toBeNull()
    expect(found.carets[0]?.face).toBeUndefined()
  })
})
