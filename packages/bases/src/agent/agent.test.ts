import { describe, expect, test } from 'vitest'
import { readBase, writeBase } from '../base-file'
import { rowsOf } from '../note-rows'
import { scanRows } from '../scan'
import { AgentError, clockOf, editedBase, filledTemplate, queryBase, rowPlace, rowWords, withProperties } from '.'

const context = { today: '2026-10-04', now: '2026-10-04T09:00:00' }
function rowsOfText(name: string, path: string, text: string) {
  const { front, tasks } = scanRows(text)
  return rowsOf({ root: `/${name}`, name }, { path, front, tasks, stamp: null, tags: [], links: [] })
}
const TABLE = 'views:\n  - type: table\n    name: All\n'
describe('a base as an agent reads it', () => {
  test('its groups and the columns its view shows', () => {
    const books = [
      ...rowsOfText('Home', 'Books/Dune.md', '---\nstatus: reading\npages: 412\n---\n'),
      ...rowsOfText('Home', 'Books/Emma.md', '---\nstatus: done\npages: 300\n---\n'),
    ]
    const base = readBase(
      `filters: file.inFolder("Books")\n${TABLE}    order: [file.name, pages]\n    groupBy:\n      property: note.status\n`,
    )
    const out = queryBase(base, undefined, books, context)
    expect(out.total).toBe(2)
    expect(out.groups.map((group) => group.key)).toEqual(['done', 'reading'])
    expect(out.groups[1]?.rows[0]).toEqual({
      path: 'Books/Dune.md',
      space: 'Home',
      'file.name': 'Dune.md',
      pages: 412,
    })
  })
  test('a task with only the fields it has', () => {
    const rows = rowsOfText('Home', 'Errands.md', '# Errands\n- [ ] Call [time:: 16:00] #admin ⏫ 📅 2026-10-04\n')
    const out = queryBase(readBase(`${TABLE}    orden:\n      rows: tasks\n`), undefined, rows, context)
    expect(out.groups[0]?.rows).toEqual([
      {
        at: expect.stringMatching(/^Errands\.md#1:[0-9a-z]+$/),
        space: 'Home',
        text: 'Call',
        due: '2026-10-04',
        time: '16:00',
        priority: 2,
        tags: ['admin'],
        section: 'Errands',
      },
    ])
  })
  test('a note by its own path and space, whatever its properties are called', () => {
    const rows = rowsOfText('Home', 'Courses/Rust.md', '---\npath: beginner\nspace: Mars\n---\nbody\n')
    const out = queryBase(readBase(TABLE), undefined, rows, context)
    expect(out.groups[0]?.rows[0]).toMatchObject({ path: 'Courses/Rust.md', space: 'Home' })
  })
  test('the clock in a zone', () => {
    expect(clockOf(new Date('2026-10-04T23:30:00Z'), 'Europe/Zurich')).toEqual({
      today: '2026-10-05',
      now: '2026-10-05T01:30:00',
      zone: 'Europe/Zurich',
    })
  })
})
describe('a new row of a base', () => {
  test('goes where the filter looks', () => {
    const base = readBase(
      `filters:\n  and:\n    - file.inFolder("Reading/Books")\n    - file.hasTag("book")\n    - status == "to read"\n${TABLE}`,
    )
    expect(rowPlace(base)).toEqual({
      folder: 'Reading/Books',
      properties: { status: 'to read', tags: ['book'] },
    })
  })
  test.each([
    ['note["due date"] == "a \\"b\\""', { 'due date': 'a "b"' }],
    ['note.Priorität == "Hoch" && files == 2', { Priorität: 'Hoch', files: 2 }],
    ['note.due == date("2026-10-04")', { due: '2026-10-04' }],
    ['note["Order #"] == "v" && note["file.x"] == "v" && note["note.x"] == "v"', {}],
    ['note["a"] == "x" || status == "y"', {}],
    ['note.a == null && file.hasTag("x", "y")', {}],
    ['file.name == "A" && status ==', {}],
  ])('where %s holds what it asks for', (filters, properties) => {
    expect(rowPlace({ ...readBase(TABLE), filters }).properties).toEqual(properties)
  })
  test('takes the view’s template first, then the base’s, filled and without its own keys', () => {
    const base = readBase(
      `orden:\n  template: "[[Templates/Book]]"\n${TABLE}  - type: cards\n    name: Shelf\n    orden:\n      template: "[[Templates/Shelf|shelf]]"\n`,
    )
    expect(rowPlace(base).template).toBe('Templates/Book')
    expect(rowPlace(base, base.views[1]).template).toBe('Templates/Shelf')
    expect(rowPlace(readBase(TABLE))).not.toHaveProperty('template')
    expect(
      filledTemplate(
        '---\nstatus: new\nrepeat: every day\n---\n# {{title}}\nAdded {{date}} at {{time}}, due {{date+1w}}\n',
        'Emma',
        context,
      ),
    ).toBe('---\nstatus: new\n---\n# Emma\nAdded 2026-10-04 at 09:00, due 2026-10-11\n')
  })
  test('keeps the tags its template has, beside the ones the base needs and the ones asked for', () => {
    const base = readBase(`filters: file.hasTag("reading")\n${TABLE}`)
    const template = '---\ntags: [book, fiction]\nstatus: new\n---\n# Dune\n'
    expect(rowWords(template, rowPlace(base).properties, { tags: ['#sci-fi'] })).toBe(
      '---\ntags: [book, fiction, reading, sci-fi]\nstatus: new\n---\n# Dune\n',
    )
  })
})
describe('properties written', () => {
  test('each kind of value, a list as a list, and taken away again', () => {
    expect(withProperties('Words', { status: 'done', pages: 3, read: true, tags: ['a', 'b'] })).toBe(
      '---\nstatus: done\npages: 3\nread: true\ntags: [a, b]\n---\nWords',
    )
    expect(withProperties('Words', { scores: [1, 10, true, null, '2'] })).toBe(
      "---\nscores: [1, 10, true, null, '2']\n---\nWords",
    )
    expect(withProperties('---\nstatus: done\n---\nWords', { status: null })).toBe('Words')
  })
  test('a key is whatever front matter reads back as one, and a note. one is the bare key', () => {
    expect(withProperties('Words', { priorität: 'Hoch', 'a.b': 1, 'Size (cm)': 2, '💰': 3 })).toBe(
      '---\npriorität: Hoch\na.b: 1\nSize (cm): 2\n💰: 3\n---\nWords',
    )
    expect(withProperties('---\nstatus: open\n---\nWords', { 'note.status': 'done' })).toBe(
      '---\nstatus: done\n---\nWords',
    )
    for (const key of ['', ' a', '-a', '#a', 'a: b', 'a\nb', 'a ', 'file.name', 'formula.cost'])
      expect(() => withProperties('', { [key]: 1 })).toThrow(AgentError)
  })
})
describe('a base edited', () => {
  test('a view added, a filter set, a formula, a view gone', () => {
    const base = readBase(TABLE)
    const edited = editedBase(base, [
      { op: 'add_view', name: 'Board', type: 'kanban', groupBy: 'note.status' },
      { op: 'set_filter', filter: 'file.inFolder("Books")' },
      { op: 'add_formula', name: 'left', formula: 'pages - read' },
      { op: 'edit_view', view: 'All', name: 'Everything', limit: 10 },
      { op: 'add_property', name: 'pages', displayName: 'Pages' },
    ])
    expect(edited.views.map((view) => view.name)).toEqual(['Everything', 'Board'])
    expect(edited.views[0]?.limit).toBe(10)
    expect(edited.views[1]?.groupBy).toEqual({ property: 'note.status', direction: 'ASC' })
    expect(edited.filters).toBe('file.inFolder("Books")')
    expect(edited.formulas.left).toBe('pages - read')
    expect(base.views).toHaveLength(1)
    expect(editedBase(edited, [{ op: 'remove_view', name: 'Board' }]).views).toHaveLength(1)
    for (const op of [
      { op: 'rename' },
      { op: 'remove_view' },
      { op: 'edit_view', type: 'list' },
      { op: 'add_view', name: 'Board' },
      { op: 'edit_view', view: 'Everything', name: 'Board' },
    ])
      expect(() => editedBase(edited, [op])).toThrow(AgentError)
    expect(() => queryBase(base, 'Board', [], context)).toThrow('there is no view called Board')
  })
  test('at most 500 ops a call', () => {
    const views = (n: number) => Array.from({ length: n }, (_, at) => ({ op: 'add_view', name: `V${at}` }))
    expect(editedBase(readBase(TABLE), views(500)).views).toHaveLength(501)
    expect(() => editedBase(readBase(TABLE), views(501))).toThrow('at most 500 ops')
  })
  test('a limit or a filter Orden could not read is gone once cleared or set', () => {
    const source = `filters:\n  xor:\n    - a\n${TABLE}    filters:\n      xor:\n        - b\n    limit: "10"\n`
    const written = (...ops: object[]) => writeBase(editedBase(readBase(source), ops), source)
    expect(written({ op: 'edit_view', view: 'All', limit: null })).not.toContain('limit')
    expect(
      written({ op: 'edit_view', view: 'All', limit: 5 }, { op: 'edit_view', view: 'All', limit: null }),
    ).not.toContain('limit')
    expect(written({ op: 'set_filter', view: 'All', filter: null })).not.toContain('- b')
    expect(written({ op: 'set_filter', filter: null })).not.toContain('- a\n')
    expect(written({ op: 'set_filter', filter: 'c == 1' })).toMatch(/^filters: c == 1\nviews:/)
  })
})
