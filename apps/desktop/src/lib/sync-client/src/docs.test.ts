import { TEXT } from '@orden/rooms'
import { expect, test } from 'vitest'
import * as Y from 'yjs'
import { Doc, HERE, MINE } from './docs'

test('a row written down at any moment holds the whole document', () => {
  const [now, changed] = [() => 1, () => undefined]
  const doc = Doc.fresh('n', 'words', 1, 7, now, changed)
  const other = new Y.Doc()
  const steps = [
    () => doc.open().transact((one) => one.doc.getText(TEXT).insert(0, 'typed '), HERE),
    () => {
      other.getText(TEXT).insert(0, 'heard ')
      Y.applyUpdate(doc.open(), Y.encodeStateAsUpdate(other), 'room')
    },
    () => doc.open().transact((one) => one.doc.getText(TEXT).insert(0, 'kept '), MINE),
    () => void doc.flush(),
  ]
  for (const step of steps) {
    step()
    const again = Doc.fromRow(doc.row(), doc.numbers(), 'words', now, changed)
    expect(again.text()).toBe(doc.text())
    expect(again.hasPending).toBe(true)
  }
})
