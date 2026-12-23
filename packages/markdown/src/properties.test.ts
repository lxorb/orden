import { describe, expect, test } from 'vitest'
import { isPropertyName } from './front-matter'
import { readProperties } from './properties'

const said = (source: string) =>
  readProperties(source)?.map((one) => ({
    key: one.key,
    kind: one.kind,
    value: one.value,
    items: one.items,
  }))
describe('a note read as rows', () => {
  test('a quoted value is text, whatever it says', () => {
    const rows = readProperties(
      "---\nzip: '007'\nflag: \"true\"\nnothing: 'null'\nids: ['01', x]\nwhen: '2025-09-08'\n---\n",
    )
    expect(rows?.map((one) => [one.key, one.kind, one.value, one.quoted ?? false])).toEqual([
      ['zip', 'text', '007', true],
      ['flag', 'text', 'true', true],
      ['nothing', 'text', 'null', true],
      ['ids', 'list', '', false],
      ['when', 'date', '2025-09-08', true],
    ])
    expect(rows?.[3]?.quotedItems).toEqual([true, false])
  })
  test('the shapes a note actually holds', () => {
    expect(
      said(
        [
          '---',
          'title: A plan',
          'count: 12',
          'weight: 1.5',
          'date: 2025-09-08',
          'done: true',
          'draft: false',
          'tags: [one, two]',
          'aliases:',
          '  - First',
          '  - Second',
          'empty:',
          '---',
          '',
          'Words.',
        ].join('\n'),
      ),
    ).toEqual([
      { key: 'title', kind: 'text', value: 'A plan', items: [] },
      { key: 'count', kind: 'number', value: '12', items: [] },
      { key: 'weight', kind: 'number', value: '1.5', items: [] },
      { key: 'date', kind: 'date', value: '2025-09-08', items: [] },
      { key: 'done', kind: 'checkbox', value: 'true', items: [] },
      { key: 'draft', kind: 'checkbox', value: 'false', items: [] },
      { key: 'tags', kind: 'list', value: '', items: ['one', 'two'] },
      { key: 'aliases', kind: 'list', value: '', items: ['First', 'Second'] },
      { key: 'empty', kind: 'text', value: '', items: [] },
    ])
  })
  test('a date with a time is still a date; quotes come off, whichever kind they are; an empty list is a list', () => {
    expect(said('---\nwhen: 2025-09-08T14:30\n---\n')?.[0]?.kind).toBe('date')
    expect(said('---\nwhen: 2025-09-08 14:30:00\n---\n')?.[0]?.kind).toBe('date')
    expect(said('---\ntitle: "A plan"\n---\n')?.[0]?.value).toBe('A plan')
    expect(said('---\ntags: [\'one\', "two"]\n---\n')?.[0]?.items).toEqual(['one', 'two'])
    expect(said('---\ntags: []\n---\n')?.[0]).toEqual({
      key: 'tags',
      kind: 'list',
      value: '',
      items: [],
    })
  })
  test('yes and no are words, not a checkbox; a note with no block has no rows; and an empty block reads as no rows rather than as unreadable', () => {
    expect(said('---\nstatus: no\n---\n')?.[0]?.kind).toBe('text')
    expect(readProperties('# Just a note\n')).toBe(null)
    expect(readProperties('')).toBe(null)
    expect(readProperties('---\n---\n')).toEqual([])
  })
  test('a list at the key’s own margin, which is YAML too', () => {
    expect(said('---\naliases:\n- One\n- Two\n---\n\nWords.\n')).toEqual([
      { key: 'aliases', kind: 'list', value: '', items: ['One', 'Two'] },
    ])
  })
})
describe('a key', () => {
  const NAMES = [
    'priorität',
    'a.b',
    'due date',
    '日期',
    'Done?',
    'Size (cm)',
    'Owner/Team',
    'R&D',
    "Kunde's",
    'x+y',
    '💰',
    '👍🏽 votes',
  ]
  test('is any name front matter reads back as itself', () => {
    const block = ['---', ...NAMES.map((name) => `${name}: v`), '---', ''].join('\n')
    expect(readProperties(block)?.map((one) => one.key)).toEqual(NAMES)
    expect(readProperties('---\nexport:\n  größe: A4\n---\n')?.[0]?.items).toEqual(['größe: A4'])
    for (const name of NAMES) expect(isPropertyName(name), name).toBe(true)
  })
  test('is not one it would read as something else, or not at all', () => {
    for (const name of [
      '',
      ' a',
      'a ',
      '-a',
      '#a',
      'a: b',
      'a:',
      'a #b',
      'a\nb',
      '[a]',
      '{a}',
      '&a',
      '*a',
      '!a',
      '|a',
      '>a',
      "'a'",
      '"a"',
      '%a',
      '@a',
      '`a',
      '? a',
    ])
      expect(isPropertyName(name), name).toBe(false)
  })
})
describe('a block this cannot draw', () => {
  test('is left as source, whole', () => {
    for (const block of [
      '---\njust some words\n---\n',
      '---\n# why this is here\ntitle: A plan\n---\n',
      '---\ntitle: A plan # for now\n---\n',
      '---\ntags: one\n  - two\n---\n',
      '---\nexport:\n  - one\n  paper: A4\n---\n',
      '---\nexport:\n  ???\n---\n',
    ]) {
      expect(readProperties(block), block).toBe(null)
    }
  })
  test('a block longer than any note’s metadata is source, whichever rows it holds', () => {
    const many = (line: (at: number) => string) =>
      ['---', ...Array.from({ length: 200 }, (_, at) => line(at)), '---', ''].join('\n')
    expect(readProperties(many((at) => `k${at}: value`))).toBe(null)
    expect(readProperties(many((at) => `k${at}: [one, two]`))).toBe(null)
    expect(readProperties(many((at) => `k${at}:`))).toBe(null)
  })
  test('rather than a table with a row missing; but Orden’s own page setup is a shape it knows, so those notes keep rows', () => {
    expect(readProperties('---\ntitle: A plan\nweird:\n  ~ what\n---\n')).toBe(null)
    expect(said('---\ntitle: A plan\nexport:\n  paper: A4\n  margin: 15mm\n---\n')).toEqual([
      { key: 'title', kind: 'text', value: 'A plan', items: [] },
      { key: 'export', kind: 'map', value: '', items: ['paper: A4', 'margin: 15mm'] },
    ])
  })
})
describe('where each row came from', () => {
  test('is the line the key is written on', () => {
    const source = '---\ntitle: A plan\ntags: [one]\n---\n'
    const rows = readProperties(source) ?? []
    expect(source.slice(rows[0]!.from, rows[0]!.to)).toBe('title: A plan')
    expect(source.slice(rows[1]!.from, rows[1]!.to)).toBe('tags: [one]')
  })
  test('and a list written under its key reaches to its last item', () => {
    const source = '---\naliases:\n  - One\n  - Two\n---\n'
    const rows = readProperties(source) ?? []
    expect(source.slice(rows[0]!.from, rows[0]!.to)).toBe('aliases:\n  - One\n  - Two')
  })
})
