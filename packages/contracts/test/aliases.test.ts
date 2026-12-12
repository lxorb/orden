import { describe, expect, test } from 'vitest'
import { aliasedArgs } from '../src/api'

describe('the one table of aliases an agent verb is read through', () => {
  test('an alias is read as its argument when that is not given, and the argument wins when both are', () => {
    expect(aliasedArgs('add_task', { text: 'Pack', tags: ['trip'], due: '2026-12-24' })).toEqual({
      title: 'Pack',
      labels: ['trip'],
      deadline: '2026-12-24',
    })
    expect(aliasedArgs('update_task', { at: 't1', title: 'Go', text: 'Stay' })).toEqual({ id: 't1', title: 'Go' })
    expect(aliasedArgs('write_note', { path: 'a.md', text: 'Hi' })).toEqual({ path: 'a.md', content: 'Hi' })
  })
  test('null is given where it takes a value off, and not given anywhere else', () => {
    expect(aliasedArgs('update_task', { id: 't1', deadline: null, due: '2026-12-24' })).toEqual({
      id: 't1',
      deadline: null,
    })
    expect(aliasedArgs('edit_canvas', { ops: [{ op: 'style', id: 'a', color: null, colour: '2' }] })).toEqual({
      ops: [{ op: 'style', id: 'a', color: null }],
    })
    expect(aliasedArgs('update_task', { id: 't1', title: null, text: 'A' })).toEqual({ id: 't1', title: 'A' })
  })
  test('an alias inside a list of ops is read in each op, and another verb’s arguments are left as they are', () => {
    expect(
      aliasedArgs('edit_canvas', {
        ops: [
          { op: 'style', id: 'a', colour: '2' },
          { op: 'remove', id: 'b' },
        ],
      }),
    ).toEqual({
      ops: [
        { op: 'style', id: 'a', color: '2' },
        { op: 'remove', id: 'b' },
      ],
    })
    expect(aliasedArgs('pdf_highlights', { text: 'words', colour: '1' })).toEqual({ text: 'words', colour: '1' })
  })
})
