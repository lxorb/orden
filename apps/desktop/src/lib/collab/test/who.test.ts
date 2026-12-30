import { afterEach, expect, test } from 'vitest'
import { awarenessUpdate, receive } from '@orden/rooms'
import { Awareness } from 'y-protocols/awareness'
import * as Y from 'yjs'
import { account } from '../../accounts/src/api'
import { peersIn, type Who } from '../../collab-rooms/src/api'
import { whoHere } from '../src/api'

const FIELDS = ['user', 'known', 'guest', 'name'] as const
function as(standing: Partial<Record<(typeof FIELDS)[number], unknown>>): Who {
  for (const field of FIELDS) {
    Object.defineProperty(account, field, { value: standing[field] ?? null, configurable: true })
  }
  return whoHere('blue')
}
const guest = (id: string) => as({ guest: { id, name: 'Mac owl' }, name: 'Mac owl' })
const known = { id: 'u-emil', email: 'emil@example.com', name: 'Emil' }
const reached = () => as({ user: known, known, name: 'Emil' })
const unreached = () => as({ known, name: 'Emil' })
afterEach(() => {
  for (const field of FIELDS) Reflect.deleteProperty(account, field)
})
function seenBy(mine: Who, ...others: Who[]) {
  const doc = new Y.Doc()
  const awareness = new Awareness(doc)
  awareness.setLocalState({ who: mine })
  for (const who of others) {
    const other = new Awareness(new Y.Doc())
    other.setLocalState({ who })
    receive(awarenessUpdate(other, [other.doc.clientID]), doc, awareness, 'room')
  }
  return peersIn(awareness, doc, 'dark', { moving: (here) => [...here] }).people.map((one) => one.name)
}
test('two guests of one name are two people, to each other and to a third', () => {
  expect(seenBy(guest('g-1'), guest('g-2'))).toEqual(['Mac owl'])
  expect(seenBy(reached(), guest('g-1'), guest('g-2'))).toEqual(['Mac owl', 'Mac owl'])
})
test('an own device whose account has not answered yet is not another person', () => {
  expect(seenBy(reached(), unreached())).toEqual([])
  expect(seenBy(unreached(), reached())).toEqual([])
})
