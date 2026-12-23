// @vitest-environment jsdom
import '@orden/markdown/eager'
import { blockIds } from '@orden/markdown/links'
import { describe, expect, test } from 'vitest'
import { noteView } from '../../test/notes'
import { reformat } from '../reformat'

const names = (text: string) => blockIds(text).map((one) => one.id)
describe.each(['| 1 | 2 | ^t1', '| 1 | 2 ^t1'])('a table row named as in %j', (row) => {
  const note = `| a | b |\n| --- | --- |\n${row}\n| 3 | 4 |\n\nend`
  test('draws only the columns the table has', () => {
    const view = noteView(`${note}‸`)
    expect(view.dom.querySelectorAll('th').length).toBe(2)
    expect([...view.dom.querySelectorAll('td')].map((cell) => cell.textContent)).toEqual(['1', '2', '3', '4'])
  })
  test('keeps its name after another cell of the table is typed in, and when the note is tidied', () => {
    const view = noteView(`${note}‸`)
    const cell = view.dom.querySelectorAll('td')[2]
    if (!cell) throw new Error('no third cell')
    cell.tabIndex = 0
    cell.focus()
    cell.textContent = '3333333'
    cell.dispatchEvent(new InputEvent('input', { bubbles: true }))
    const text = view.state.doc.toString()
    expect(text).toContain('3333333')
    expect(names(text)).toEqual(['t1'])
    expect(names(reformat(note))).toEqual(['t1'])
  })
})
