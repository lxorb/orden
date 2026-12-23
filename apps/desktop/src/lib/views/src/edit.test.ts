import { readBase } from '@orden/bases'
import { expect, test } from 'vitest'
import { edited, placed, renamedGroup, renameFormula } from './edit'

const base = readBase(`filters: 'note.priority == "Low" || note.status == "Low"'
views:
  - type: kanban
    name: Board
    groupBy:
      property: note.status
      direction: ASC
    filters: 'status != "Low" && priority == "Low"'
  - type: table
    name: Table
    filters:
      and:
        - '"Low" == status'
        - 'status.contains("Low") && tags.contains("Low")'
        - 'note["status"] != "Low"'
`)
test('an option renamed in the filters only comparisons of the renamed property change, not another with the same words', () => {
  const renamed = renamedGroup(base, 'note.status', 'Low', 'Backlog')
  expect(renamed.filters).toBe('note.priority == "Low" || note.status == "Backlog"')
  expect(renamed.views[0]?.filters).toBe('status != "Backlog" && priority == "Low"')
  expect(renamed.views[1]?.filters).toEqual({
    and: ['"Backlog" == status', 'status.contains("Backlog") && tags.contains("Low")', 'note["status"] != "Backlog"'],
  })
})
test('a change made to a list on the screen lands on the thing that was shown, wherever the file holds it now', () => {
  const sort = (property: string) => ({ property, direction: 'ASC' as const })
  const [a, b, c, next] = [sort('a'), sort('b'), sort('c'), sort('next')]
  expect(edited([c, sort('a'), b], [a, b], 0, next)).toEqual([c, next, b])
  expect(edited([c, a], [a, b], 1, null)).toEqual([c, a])
  expect(edited([a, a], [a, a], 1, next)).toEqual([a, next])
  expect(placed(['x', 'a', 'b', 'c'], 'c', 'a', true)).toEqual(['x', 'a', 'c', 'b'])
  expect(placed(['x', 'a'], 'gone', 'a', true)).toEqual(['x', 'a'])
})
test('a formula that gets a new name keeps its column in every view', () => {
  const two = readBase(`formulas:
  Pages: pages * 2
views:
  - type: table
    name: One
    order: [file.name, formula.Pages]
  - type: table
    name: Two
    order: [formula.Pages]
    sort: [{ property: formula.Pages, direction: DESC }]
    summaries: { formula.Pages: Sum }
`)
  const [one, other] = renameFormula(two, 'Pages', 'Double').views
  expect(one?.order).toEqual(['file.name', 'formula.Double'])
  expect(other).toMatchObject({
    order: ['formula.Double'],
    sort: [{ property: 'formula.Double', direction: 'DESC' }],
    summaries: { 'formula.Double': 'Sum' },
  })
})
