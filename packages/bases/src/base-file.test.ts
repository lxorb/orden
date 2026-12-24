import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { readBase, writeBase } from './base-file'

const here = join(import.meta.dirname, 'fixtures')
const fixture = (name: string) => readFileSync(join(here, name), 'utf8')
const FILES = [
  ...readdirSync(join(here, 'kepano'))
    .filter((name) => name.endsWith('.base'))
    .map((name) => `kepano/${name}`),
  'obsidian-help.base',
  'orden-example.base',
]
describe('a base read and written unchanged', () => {
  test.each(FILES)('%s comes back byte for byte, through a copy of its base too', (name) => {
    const source = fixture(name)
    const copy = structuredClone(readBase(source))
    expect(writeBase(copy, source)).toBe(source)
  })
})
describe('reading', () => {
  test("the help page's example, every part", () => {
    const base = readBase(fixture('obsidian-help.base'))
    expect(base.filters).toEqual({
      or: [
        'file.hasTag("tag")',
        { and: ['file.hasTag("book")', 'file.hasLink("Textbook")'] },
        { not: ['file.hasTag("book")', 'file.inFolder("Required Reading")'] },
      ],
    })
    expect(base.formulas).toEqual({
      formatted_price: 'if(price, price.toFixed(2) + " dollars")',
      ppu: '(price / age).toFixed(2)',
    })
    expect(base.properties['formula.formatted_price']?.displayName).toBe('Price')
    expect(base.summaries).toEqual({ customAverage: 'values.mean().round(3)' })
    expect(base.views[0]).toMatchObject({
      type: 'table',
      name: 'My table',
      limit: 10,
      groupBy: { property: 'note.age', direction: 'DESC' },
      order: ['file.name', 'file.ext', 'note.age', 'formula.ppu', 'formula.formatted_price'],
      summaries: { 'formula.ppu': 'Average' },
    })
  })
  test("a layout's own keys are kept as options", () => {
    const base = readBase(fixture('kepano/Map.base'))
    expect(base.views[1]?.options).toMatchObject({
      coordinates: 'note.coordinates',
      defaultZoom: 10.6,
      markerIcon: 'formula.Icon',
      columnSize: { 'file.name': 162 },
    })
    expect(base.views[0]?.sort).toEqual([
      { property: 'last', direction: 'DESC' },
      { property: 'type', direction: 'ASC' },
      { property: 'loc', direction: 'ASC' },
    ])
  })
  test("Orden's key, at the top and in a view", () => {
    const base = readBase(fixture('orden-example.base'))
    expect(base.orden.template).toBe('[[Templates/Bug]]')
    expect(base.orden.id).toEqual({ property: 'id', prefix: 'BUG' })
    expect(base.orden.properties.status?.options).toEqual([
      { value: 'To do', group: 'todo', tone: 'neutral' },
      { value: 'Doing', group: 'doing', tone: 'info' },
      { value: 'Review', group: 'doing', tone: 'warning' },
      { value: 'Done', group: 'done', tone: 'success' },
    ])
    expect(base.views[0]?.orden).toMatchObject({
      subGroupBy: { property: 'note.assignee', direction: 'ASC' },
      order: { 'To do': ['Bugs/Sync loses a rename.md', 'Bugs/Glass on Linux.md'] },
    })
    expect(base.views[2]?.orden.date).toBe('note.due')
    expect(base.views[3]?.orden.rows).toBe('tasks')
    expect(base.views[3]?.filters).toEqual({ and: ['!task.done'] })
  })
  test("a board's own keys, and a card size Orden does not know left as written", () => {
    const source =
      'views:\n  - type: kanban\n    name: B\n    cardSize: 180\n    orden:\n      cardSize: large\n      groups: [Done, To do]\n      noneFirst: true\n      hideEmpty: true\n      colourColumns: false\n'
    const base = readBase(source)
    expect(base.views[0]?.orden).toMatchObject({
      cardSize: 'large',
      groups: ['Done', 'To do'],
      noneFirst: true,
      hideEmpty: true,
      colourColumns: false,
    })
    expect(base.views[0]?.options.cardSize).toBe(180)
    expect(writeBase(base, source)).toBe(source)
    expect(readBase(source.replace('large', 'huge')).views[0]?.orden.cardSize).toBeUndefined()
  })
  test('an empty file is an empty base, and a broken one an error', () => {
    expect(readBase('').views).toEqual([])
    for (const broken of ['views: [\n', 'some words\n', '- a list\n']) {
      expect(() => readBase(broken)).toThrow()
      expect(() => writeBase(readBase(''), broken)).toThrow()
    }
  })
  test('keys nobody knows are kept, at every level', () => {
    const base = readBase(
      'plugin: 1\nviews:\n  - type: chart\n    name: C\n    orden:\n      bars: 3\norden:\n  later: true\n',
    )
    expect(base.kept).toEqual({ plugin: 1 })
    expect(base.views[0]?.orden.kept).toEqual({ bars: 3 })
    expect(base.orden.kept).toEqual({ later: true })
  })
  test('an empty one too, in a copy of the base', () => {
    const source =
      'views:\n  - type: chart\n    name: C\n    own: []\n    orden:\n      bars: {}\nplugin: {}\norden:\n  later: []\n'
    expect(writeBase(readBase(source))).toBe(source)
  })
})
describe('writing a change', () => {
  test('touches only the lines that change', () => {
    const source = fixture('kepano/Books.base')
    const base = readBase(source)
    const first = base.views[0]
    if (!first) throw new Error('no view')
    first.limit = 5
    const written = writeBase(base, source)
    const before = source.split('\n')
    const after = written.split('\n')
    expect(after.length).toBe(before.length + 1)
    expect(after.filter((line) => !before.includes(line))).toEqual(['    limit: 5'])
  })
  test('a new view is added at the end and the rest stays as written', () => {
    const source = fixture('kepano/Map.base')
    const base = readBase(source)
    base.views.push({
      type: 'calendar',
      name: 'Visits',
      order: ['file.name'],
      sort: [],
      summaries: {},
      orden: { date: 'note.last', kept: {} },
      options: {},
    })
    const written = writeBase(base, source)
    expect(written.startsWith(source.trimEnd())).toBe(true)
    expect(written.slice(source.trimEnd().length)).toBe(
      '\n  - type: calendar\n    name: Visits\n    order:\n      - file.name\n    orden:\n      date: note.last\n',
    )
    expect(readBase(written).views.at(-1)?.orden.date).toBe('note.last')
  })
  test('a formula is taken out whatever it is called', () => {
    for (const name of ['other', 'toString', 'constructor', 'valueOf', 'hasOwnProperty']) {
      const source = `formulas:\n  ${name}: 1 + 1\n  kept: file.name\nviews:\n  - type: table\n    name: A\n`
      const base = readBase(source)
      base.formulas = { kept: 'file.name' }
      expect(writeBase(base, source)).toBe('formulas:\n  kept: file.name\nviews:\n  - type: table\n    name: A\n')
    }
  })
  test('a quoted filter keeps its quotes when another one changes', () => {
    const source = fixture('kepano/Books.base')
    const base = readBase(source)
    base.filters = {
      and: ['categories.contains(link("Books"))', '!file.name.contains("Templates")'],
    }
    const written = writeBase(base, source)
    expect(written).toContain(`    - '!file.name.contains("Templates")'`)
    expect(written).toContain('    - categories.contains(link("Books"))\n')
  })
  test('filters set on a base whose own Orden could not read replace them, once', () => {
    const source = 'filters:\n  xor:\n    - a\nviews:\n  - type: table\n    name: A\n'
    const base = readBase(source)
    base.filters = 'b == 1'
    const written = writeBase(base, source)
    expect(written).toBe('filters: b == 1\nviews:\n  - type: table\n    name: A\n')
  })
  test("a base's unreadable filters keep their place at the top of a new file", () => {
    const source = 'filters:\n  xor:\n    - a\nviews:\n  - type: table\n    name: A\n'
    expect(writeBase(readBase(source))).toBe(source)
  })
  test("a view's filters and limit Orden cannot read stay as written when another key changes", () => {
    const source = 'views:\n  - type: table\n    name: A\n    filters:\n      xor:\n        - a\n    limit: "10"\n'
    const base = readBase(source)
    const view = base.views[0]
    if (!view) throw new Error('no view')
    expect(view.filters).toBeUndefined()
    expect(view.limit).toBeUndefined()
    view.name = 'B'
    expect(writeBase(base, source)).toBe(source.replace('name: A', 'name: B'))
  })
  test('a removed view goes, and its neighbours stay', () => {
    const source = fixture('kepano/Books.base')
    const base = readBase(source)
    base.views.splice(1, 1)
    const written = writeBase(base, source)
    expect(written).not.toContain('Top rated')
    expect(readBase(written).views.map((view) => view.name)).toEqual(['Books', 'Author', 'Genre'])
  })
  test("Orden's key is written where Obsidian leaves it alone", () => {
    const base = readBase('views:\n  - type: table\n    name: All\n')
    base.orden.template = '[[Templates/Bug]]'
    const first = base.views[0]
    if (!first) throw new Error('no view')
    first.orden.rows = 'tasks'
    first.orden.showCompleted = true
    expect(writeBase(base, 'views:\n  - type: table\n    name: All\n')).toBe(
      [
        'views:',
        '  - type: table',
        '    name: All',
        '    orden:',
        '      rows: tasks',
        '      showCompleted: true',
        'orden:',
        "  template: '[[Templates/Bug]]'",
        '',
      ].join('\n'),
    )
  })
  test('a new file from nothing', () => {
    const base = readBase('')
    base.filters = { and: ['file.inFolder("Bugs")'] }
    base.views.push({
      type: 'table',
      name: 'All',
      order: [],
      sort: [{ property: 'file.name', direction: 'ASC' }],
      summaries: {},
      orden: { kept: {} },
      options: {},
    })
    const written = writeBase(base)
    expect(written).toBe(
      [
        'filters:',
        '  and:',
        '    - file.inFolder("Bugs")',
        'views:',
        '  - type: table',
        '    name: All',
        '    sort:',
        '      - property: file.name',
        '        direction: ASC',
        '',
      ].join('\n'),
    )
    expect(readBase(written)).toEqual(base)
  })
  test('a comment stays with its view, sort, filter or name when another one goes or they change places', () => {
    const source = `# mine
filters:
  and:
    # to begin with
    - a == 1 # first
    - b == 2 # second
properties:
  # when
  due:
    displayName: Due
  # who
  by:
    displayName: By
views:
  # shown first
  - type: table # all of them
    name: All
  - type: board # by state
    name: Board
    sort:
      # at the top
      - due # soonest
      - property: name # then by name
`
    const base = readBase(source)
    base.filters = { and: ['b == 2'] }
    delete base.properties.due
    base.views.reverse()
    base.views[0]?.sort.reverse()
    expect(writeBase(base, source)).toBe(`# mine
filters:
  and:
    - b == 2 # second
properties:
  # who
  by:
    displayName: By
views:
  - type: board # by state
    name: Board
    sort:
      - property: name # then by name
      # at the top
      - due # soonest
  # shown first
  - type: table # all of them
    name: All
`)
  })
})
test('what this version cannot read stays as it is written, beside whatever changes', () => {
  const source = `formulas:
  half: [ a, b ]
views:
  - name: A
    sort:
      - direction: DESC # which one?
      - property: due
        nulls: last
    groupBy: [ status ]
    orden:
      rows: files # from a newer Orden
      cardSize: huge
      order: none
  - name: [ mine ]
orden:
  properties:
    status:
      options:
        - tone: '3'
        - value: Todo
          group: blocked
`
  const base = readBase(source)
  const [view] = base.views
  if (!view) throw new Error('no view')
  view.sort = []
  expect(writeBase(base, source)).toBe(source.replace('      - property: due\n        nulls: last\n', ''))
  view.sort = [{ property: 'due', direction: 'ASC' }]
  view.name = 'B'
  view.sort.push({ property: 'name', direction: 'ASC' })
  view.orden.lines = 2
  base.orden.properties.status?.options?.push({ value: 'Done' })
  expect(writeBase(base, source)).toBe(
    source
      .replace('name: A', 'name: B')
      .replace('      - direction: DESC # which one?\n', '')
      .replace(
        '        nulls: last\n',
        '        nulls: last\n      - property: name\n        direction: ASC\n      - direction: DESC # which one?\n',
      )
      .replace('order: none\n', 'order: none\n      lines: 2\n')
      .replace("        - tone: '3'\n", '')
      .replace('group: blocked\n', "group: blocked\n        - value: Done\n        - tone: '3'\n"),
  )
})
test('a view keeps its name and its filter when the view that said them for both goes or changes', () => {
  const source = `views:
  - type: table
    filters: &mine
      and:
        - a == 1
  - type: board
    filters: *mine # as above
`
  const base = readBase(source)
  const [first, second] = base.views
  if (!first || !second) throw new Error('no views')
  const changed = readBase(writeBase({ ...base, views: [{ ...first, filters: 'b == 2' }, second] }, source))
  expect(changed.views.map((one) => one.filters)).toEqual(['b == 2', { and: ['a == 1'] }])
  expect(writeBase({ ...base, views: [second] }, source)).toBe(`views:
  - type: board
    filters:
      and:
        - a == 1
      # as above
    name: View 2
`)
})
describe('keys this version does not know', () => {
  test('stay on an option and on the id when the base is written again', () => {
    const yaml = `views:
  - type: table
    name: All
orden:
  id:
    property: num
    prefix: T-
    start: 100
  properties:
    status:
      options:
        - value: Todo
          group: todo
          colour: red
          icon: star
`
    const base = readBase(yaml)
    const view = base.views[0]
    if (!view) throw new Error('no view')
    const written = readBase(writeBase({ ...base, views: [{ ...view, name: 'Renamed' }] }, yaml))
    expect(written.orden.id?.kept).toEqual({ start: 100 })
    expect(written.orden.properties.status?.options?.[0]).toEqual({
      value: 'Todo',
      group: 'todo',
      kept: { colour: 'red', icon: 'star' },
    })
    expect(written.views[0]?.name).toBe('Renamed')
  })
  test('spells out what two views share, in a file it makes', () => {
    const base = readBase('views: [{ type: table, name: A, sort: [{ property: note.a }], groupBy: note.b }]')
    const [view] = base.views
    if (!view) throw new Error('no view')
    const written = writeBase({ ...base, views: [view, { ...view, name: 'B' }] })
    expect(written).not.toMatch(/[&*]a\d/)
    expect(readBase(written).views.map((one) => one.sort)).toEqual([view.sort, view.sort])
  })
})
