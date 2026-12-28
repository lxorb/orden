import { describe, expect, test } from 'vitest'
import { lineAt, lineStarts } from './lines'
import { type Hit, lineNow, Matcher } from './match'
import table from './match-table.json'
import { pieces } from './task'
import { parseQuery, type Query } from './query'

const NOTE = `---
status: done
project: Orden
---

# Meeting notes #work/2026

Alpha met Beta on Monday.
Gamma was away.

## Later

Beta wrote it up. #done

\`\`\`
#notatag
\`\`\`
`
const note = (body = NOTE) => ({
  path: '/space/Work/Meeting.md',
  relative: 'Work/Meeting.md',
  name: 'Meeting.md',
  body,
})
const matcher = (source: string) => new Matcher(parseQuery(source))
const answers = (source: string, body?: string) => matcher(source).spans(note(body)) !== null
const hits = (source: string, body?: string): Hit[] => matcher(source).hits(note(body), 50)
const lines = (source: string, body?: string) => hits(source, body).map((hit) => hit.text)
const marked = (source: string, body?: string) =>
  hits(source, body).flatMap((hit) => hit.ranges.map((range) => hit.text.slice(range.from, range.to)))
const said = (name: string, body: string | undefined, yes: string[], no: string[]) => {
  test.each([...yes.map((source) => [source, true] as const), ...no.map((source) => [source, false] as const)])(
    `${name}: %s is %s`,
    (source, expected) => {
      expect(answers(source, body)).toBe(expected)
    },
  )
}
const front = (matter: string) => `---\n${matter}\n---\n\nWords.\n`

describe('what a note answers', () => {
  said(
    'words',
    undefined,
    [
      ...['alpha', 'ALPHA', 'gamma alpha', '"met Beta"', 'alpha -zeta', '-zeta', 'zeta OR gamma', 'case: Alpha'],
      ...['orden', 'status', 'content:alpha', 'case: content:Alpha', '/G[a-z]+a/', '/gamma/i'],
    ],
    [
      ...['zeta', 'alpha zeta', '"Beta met"', 'alpha -gamma', '-alpha', 'zeta OR omega', 'case: ALPHA'],
      ...['content:orden', 'content:status', 'case: content:alpha', '/Z[a-z]+a/', '/gamma/', '/([a-/'],
    ],
  )
  said('its place', undefined, ['path:Work/', 'path:work/', 'file:Meeting'], ['path:Drafts/', 'file:Agenda'])
  said(
    'its tags',
    undefined,
    ['tag:done', 'tag:#done', 'tag:work', 'tag:work/2026'],
    ['tag:missing', 'tag:work/2025', 'tag:notatag', 'tag:Meeting'],
  )
  said(
    'a deep tag',
    'words #work/orden/edges and #a//b more\n',
    ['tag:work', 'tag:work/orden', 'tag:work/orden/edges', 'tag:a/b', 'tag:a'],
    ['tag:work/ni', 'tag:work/orden/edges/deeper'],
  )
  for (const tags of ['tags: [work/orden, other]', 'tags:\n  - work/orden\n  - other']) {
    said('tags of the front matter', front(tags), ['tag:work', 'tag:work/orden', 'tag:other'], ['tag:missing'])
  }
  said('a note with no front matter', 'status: done\n', ['content:status'], ['[status]'])
  said('front matter nobody closed', '---\nstatus: done\n\n# Plan\n', ['content:status'], ['[status]', '[status:done]'])
  said('a sigma', 'οδοστρωμα ΔΟΣ\n', ['ΟΔΟΣ', 'δοσ'], [])
})

describe('nearness', () => {
  said(
    'lines and paragraphs',
    'alpha here\nbeta there\n\nalpha and beta\n',
    ['line:(alpha beta)', 'line:(alpha -beta)', 'line:(content:alpha content:and)', 'block:(alpha there)'],
    ['line:(alpha there)', 'line:(beta -there -alpha)', 'block:(there and)'],
  )
  said(
    'sections, the words before the first heading being one, and a comment in code no heading',
    'first words\n\n# One\n\nalpha\n```sh\n# comment\n```\nbeta\n\n# Two\n\ngamma\n',
    ['section:(first words)', 'section:(alpha beta)'],
    ['section:(first alpha)', 'section:(beta gamma)'],
  )
  test('a line ends before its carriage return', () => {
    expect(lines('line:/done$/', 'a done\r\nb\r\n')).toEqual(['a done'])
  })
})

describe('tasks', () => {
  const [plan, paper, ledger, nested] = [
    '- [ ] write the plan',
    '- [x] read the paper',
    '- [ ] send the ledger',
    '- [X] a nested one that is done',
  ]
  const TASKS = `# Week\n\n${plan}\n${paper}\n${ledger}\n    ${nested}\n- not a task\n\n\`\`\`md\n- [ ] an example\n\`\`\`\nmilk here\n`
  test.each([
    ['task:plan', [plan]],
    ['task:', [plan, paper, ledger, nested]],
    ['task-todo:the', [plan, ledger]],
    ['task-todo:', [plan, ledger]],
    ['task-done:the', [paper]],
    ['task-done:nested', [nested]],
    ['task-done:x', []],
    ['task:"not a task"', []],
    ['task:(write plan)', [plan]],
    ['task:(write ledger)', []],
  ])('%s finds %j', (source, expected) => {
    expect(lines(source, TASKS)).toEqual(expected)
  })
  test('found by their box alone have no words to replace', () => {
    const bare = (source: string) => hits(source, TASKS).map((hit) => hit.bare ?? false)
    expect(bare('task-todo: milk')).toEqual([true, true, false])
    expect(bare('task:plan')).toEqual([false])
  })
})

describe('a property', () => {
  said(
    'held against a value',
    front('duration: 4\ndue: 2026-09-01\npages: 150\nStatus: done # finished\nempty:\nn: 5.0'),
    [
      ...['[duration:<5]', '[duration:<=4]', '[duration:>3]', '[n:=5]', '[pages:100..200]', '[pages:150..150]'],
      ...[
        '[due:>2026-08-31]',
        '[due:<2026-10-01]',
        '[due:<5]',
        '[status]',
        '[status:don]',
        '[status:=done]',
        '[status:>a]',
      ],
      ...['[missing:null]', '[empty:null]'],
    ],
    [
      ...['[duration:<4]', '[duration:>=5]', '[n:=50]', '[pages:151..200]', '[due:>2026-09-02]', '[due:>5]'],
      ...['[missing]', '[status:open]', '[status:=don]', '[status:finished]', '[status:>z]', '[status:null]'],
    ],
  )
  said(
    'a time, against which a bare day is the whole of that day',
    front('due: 2026-11-15 10:30'),
    [
      '[due:<=2026-11-15]',
      '[due:2026-11-01..2026-11-15]',
      '[due:=2026-11-15]',
      '[due:<2026-11-16]',
      '[due:>2026-11-15 10:00]',
    ],
    ['[due:>2026-11-15]', '[due:<2026-11-15 10:00]'],
  )
  said('a day against a time', front('due: 2026-11-15'), ['[due:>=2026-11-15 10:00]'], ['[due:>2026-11-15 10:00]'])
  said('no day', front('due: 2026-11-15Z'), [], ['[due:=2026-11-15]'])
  said('a time in UTC', front('due: 2026-11-15T09:00:00Z'), ['[due:<2026-11-15 10:00]'], [])
  said('a time with an offset', front('due: 2026-11-15t11:30:00.250+02:00'), ['[due:>2026-11-15 10:00]'], [])
  for (const list of ['who:\n  - Herbert\n  # later\n  - Asimov', 'who: [Herbert, "Asimov"]']) {
    said('a list', front(list), ['[who]', '[who:Herb]', '[who:=Asimov]'], ['[who:Clarke]', '[who:=Asim]', '[who:null]'])
  }
  said('quoted', front('status: "done"\nrating: \'5\''), ['[status:=done]', '[rating:>3]'], ['[rating:<3]'])
  for (const nothing of ['null', 'Null', 'NULL', '~', '""', '[]']) {
    said(
      `nothing as ${nothing}`,
      front(`n: ${nothing}`),
      ['[n:null]'],
      ['[n:>2026-01-01]', '[n:<5]', '[n:>5]', '[n:0..9]'],
    )
  }
  said('no null', front('n: nullable'), ['[n:nullable]'], ['[n:null]'])
  said('behind a byte order mark', `\uFEFF${front('who:\n  - Herbert')}`, ['[who:=Herbert]'], [])
  said(
    'in a note of CRLF',
    '---\r\nstatus:\r\n  - open\r\n---\r\nalpha\r\n',
    ['[status:open] alpha'],
    ['[status:null]'],
  )
})

describe('a regular expression', () => {
  said(
    'that backtracks without end finds nothing rather than hang the page',
    'aa! ab a;',
    ['/\\p{L}+!/', '/a+!/'],
    ['/(a+)+b/', '/(a|A)*b/i', '/(\\p{L}+)+;/', '/(\\u{61}+)+;/'],
  )
  test.each([
    ['/B[a-z]+a on/', NOTE, ['Beta on']],
    ['/x./', 'x😀 end', ['x😀']],
    ['/[^a]/', '😀', ['😀']],
    ['/a\\-b/', 'a-b', ['a-b']],
    ['/{x/', 'a{x', ['{x']],
    ['/の./', 'のnoteのanotherのnote', ['のn', 'のa', 'のn']],
  ])('%s takes characters whole and reads loose escapes', (source, body, expected) => {
    expect(marked(source, body)).toEqual(expected)
  })
  test.each(['/the.*zebra/', '/zebra(?!s)/', '/[\\s\\S]{0,4}zebra/', '/\\bzebra\\b/'])(
    '%s finds its match at the end of a long note',
    (source) => {
      const body = `${`${'the cat sat on the mat '.repeat(20)}\n`.repeat(400)}the zebra\n`
      expect([lines(source, body), answers(`-${source}`, body)]).toEqual([['the zebra'], false])
    },
  )
  test('leaves one very long line unread only where it would not end there', () => {
    const blob = `[font](data:font/woff2;base64,${'iVBORw0KGgo'.repeat(16_000)}TODO@b.c)`
    const body = `# Shots\n\nfix the TODO here\n\n${blob}\n\nmail me at me@example.com\n`
    expect(lines('/.*TODO/', body)).toEqual(['fix the TODO here'])
    expect(lines('/\\S+@\\S+\\.\\S+/', body)).toEqual(['mail me at me@example.com'])
    expect(answers('/BORw0K/', body)).toBe(true)
    const paragraph = `${'the quarter plan and the wind above the field, '.repeat(120)}thinking`
    expect([answers('/\\w+ing\\b/', paragraph), answers('/\\w+ingz/', paragraph)]).toEqual([true, false])
    const ends = ['/.*TODO/', '/BORw0K/', 'plain'].map((source) => {
      const one = matcher(source)
      one.spans(note(body))
      return one.ended
    })
    expect(ends).toEqual(['slow', 'whole', 'whole'])
  })
  test.each([
    ['-/(a+)+b/', false],
    ['-(-/(a+)+b/)', false],
    ['-(line:/(a+)+b/)', false],
    ['ab -/(a+)+b/', false],
    ['-(gone /(a+)+b/)', true],
    ['/(a+)+b/ OR ab', true],
  ])('that was not carried out decides no note alone: %s is %s', (source, found) => {
    const one = matcher(source)
    expect(one.hits(note('aa! ab a;'), 1).length > 0).toBe(found)
    expect(one.ended).toBe('slow')
  })
  const picture = `- [ ] ![a](data:image/png;base64,${'iVBORw0KGgo'.repeat(200_000)}) mail me@example.com\n`
  const long = `${'foo bar '.repeat(300)}foo bar`
  test.each(table as [Query, string, boolean][])(
    'or a word reads a picture and a long line by the table of both matchers: %j in %j is %j',
    (query, body, found) => {
      const one = new Matcher(query)
      const rows = one.hits(note(body.replace('PICTURE', picture).replace('LONG', long)), 50)
      expect(rows.length > 0).toBe(found)
      expect(one.ended).toBe('whole')
      for (const row of rows) expect(row.text).not.toContain('  ')
    },
  )
})

describe('a row', () => {
  test.each([
    ['gamma', undefined, ['Gamma was away.'], ['Gamma']],
    ['content:GAMMA', undefined, ['Gamma was away.'], ['Gamma']],
    ['beta', undefined, ['Alpha met Beta on Monday.', 'Beta wrote it up. #done'], ['Beta', 'Beta']],
    ['beta', '   indented Beta here\n', ['indented Beta here'], ['Beta']],
    ['beta', '\uFEFF\u{1f600} beta\u00a0\n', ['\u{1f600} beta'], ['beta']],
    ['beta', '\u0085beta\n', ['\u0085beta'], ['beta']],
    ['file:Meeting', undefined, ['# Meeting notes #work/2026'], []],
    ['file:Meeting', '\nthe first words\n', ['the first words'], []],
    ['file:Meeting', '---\nstatus: done\n', ['---'], []],
  ])('of %s in %j is its line, with the words marked', (source, body, text, words) => {
    expect([lines(source, body), marked(source, body)]).toEqual([text, words])
  })
  test('counts its line from zero, and says whether it has words to replace', () => {
    expect(hits('gamma')).toMatchObject([{ line: 8 }])
    expect(hits('path:Meeting', 'beta\n')).toMatchObject([{ bare: true }])
  })
  test('is cut short, and only as many as were asked for', () => {
    const [hit] = hits('beta', `${'x'.repeat(400)} beta\n`)
    expect([hit?.text.length, hit?.ranges, hit?.bare]).toEqual([200, [], undefined])
    expect(matcher('beta').hits(note('beta\n'.repeat(20)), 3)).toHaveLength(3)
  })
  test('is on the line its offset is on', () => {
    const starts = lineStarts('a\nbb\n\nc')
    expect(starts).toEqual([0, 2, 5, 6])
    expect([0, 1, 2, 4, 5, 6].map((at) => lineAt(starts, at))).toEqual([0, 0, 1, 1, 2, 3])
  })
})
test('a hit is drawn with every letter once, though two words of the search share some', () => {
  const [hit] = hits('plan planning lan', 'no planning, a plan')
  const drawn = pieces(hit!.text, hit!.ranges)
  expect(drawn.map((one) => one.text).join('')).toBe('no planning, a plan')
  expect(drawn.filter((one) => one.mark).map((one) => one.text)).toEqual(['plan', 'ning', 'plan'])
})
test('a row leads to its line, though the note stores the marks apart', () => {
  const body = 'eins\nKla\u0308rung\n'
  const [hit] = new Matcher(parseQuery('klärung')).hits(note(body), 5)
  expect(hit && lineNow(hit, `null\n${body}`)).toBe(2)
})
