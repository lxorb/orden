// @vitest-environment jsdom
import { forceParsing } from '@codemirror/language'
import { beforeAll, expect, test } from 'vitest'
import { createEditor } from '../editor'
import { insertTableToEdit } from './keymap'
import { cellsTakeFocus, keptViews } from '../../test/views'

const TABLE = 'words\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n\nend'
const open = keptViews()
beforeAll(cellsTakeFocus)
test('a table asked for inside a table is refused, and the table there is left as it was', () => {
  const inside = TABLE.indexOf('| 1') + 2
  const view = createEditor({ parent: document.body, doc: TABLE, selection: { anchor: inside } })
  open.push(view)
  forceParsing(view, TABLE.length, 10_000)
  expect(insertTableToEdit(view)).toBe(false)
  expect(view.state.doc.toString()).toBe(TABLE)
  expect(document.activeElement?.tagName).not.toBe('TH')
})
