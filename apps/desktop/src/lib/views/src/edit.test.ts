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
  const numbered = readBase(`filters: 'prio == 1 || [1, 2].contains(size) || prio == "1"'`)
  expect(renamedGroup(numbered, 'prio', '1', '4').filters).toBe('prio == 4 || [1, 2].contains(size) || prio == "4"')
  expect(renamedGroup(numbered, 'prio', '1', 'low').filters).toMatch(/^prio == "low" /)
  const minus = readBase('filters: prio == -1 || [-1, 2].contains(prio) || prio == -(1)')
  expect(renamedGroup(minus, 'prio', '-1', '3').filters).toBe('prio == 3 || [3, 2].contains(prio) || prio == -(1)')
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
test('a formula that gets a new name has it everywhere the base names the formula, and nowhere else', () => {
  const said = (column: string, member: string, key: string) => `formulas:
  ${key}: pages * 2
  Later: '${member} + note.Pages + formula["${key}"]'
filters: '${member} > 1 && file.name != "formula.Pages"'
properties:
  ${column}: { displayName: Twice }
views:
  - type: table
    name: formula.Pages
    filters: { and: [ '${member}', { not: [ '!${member}' ] } ] }
    order: [ file.name, ${column} ]
    sort: [ { property: ${column}, direction: DESC } ]
    groupBy: { property: ${column}, direction: ASC }
    summaries: { ${column}: Sum }
    columnSize: { ${column}: 120 }
    orden:
      colour: 'if(${member} > 3, "1", null)'
      date: ${column}
      value: ${column}
`
  const before = readBase(said('formula.Pages', 'formula.Pages', 'Pages'))
  const after = readBase(said('formula.Two times', 'formula["Two times"]', 'Two times'))
  expect(renameFormula(before, 'Pages', 'Two times').base).toEqual(after)
  const written = readBase(`formulas: { A: '1', A-2: '2' }
views:
  - type: table
    order: ['formula["A"]', formula.A + 1, formula.A-2]
    orden: { order: { x: [notes/formula.A.md] } }
`)
  const [view] = renameFormula(written, 'A', 'B').base.views
  expect(view?.order).toEqual(['formula["B"]', 'formula.B + 1', 'formula.A-2'])
  expect(view?.orden.order).toEqual({ x: ['notes/formula.A.md'] })
})
test('a formula that gets a name in use keeps what is called so already', () => {
  const taken = readBase(`formulas: { A: '(formula).B', B: '2' }
properties: { formula.A: { displayName: One }, 'formula.B 2': { displayName: Left over } }
orden: { properties: { A: { format: euro }, 'B 2': { format: percent } } }
`)
  const renamed = renameFormula(taken, 'A', 'B').base
  expect(renamed.formulas).toEqual({ 'B 2': '(formula).B', B: '2' })
  expect(renamed.properties['formula.B 2']?.displayName).toBe('One')
  expect(renamed.orden.properties['B 2']?.format).toBe('percent')
  expect(renameFormula(taken, 'B', 'C d').base.formulas.A).toBe('(formula)["C d"]')
})
