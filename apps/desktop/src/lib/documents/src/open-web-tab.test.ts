import { describe, expect, test } from 'vitest'
import { secondWebTabs } from './open'

const tab = (kind: string, note: object) => ({ kind, note })
describe('a second tab over a web page', () => {
  const site = {}
  const note = {}
  test('is found against the tab that was open before it', () => {
    const open = tab('web', site)
    const copy = tab('web', site)
    expect(secondWebTabs([open], [copy, open])).toEqual([[copy, open]])
  })
  test('against the first where none was open before, as a session arrives', () => {
    const one = tab('web', site)
    const two = tab('web', site)
    expect(secondWebTabs([], [one, two])).toEqual([[two, one]])
  })
  test('is nothing for a note in two panes', () => {
    expect(secondWebTabs([], [tab('note', note), tab('note', note)])).toEqual([])
  })
  test('is nothing for one tab moved about', () => {
    const open = tab('web', site)
    expect(secondWebTabs([open], [open])).toEqual([])
  })
})
