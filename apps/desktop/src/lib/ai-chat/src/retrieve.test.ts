import { describe, expect, test } from 'vitest'
import type { Hit } from '@orden/scan/search/match'
import {
  citationLinks,
  citedIn,
  excerpt,
  frontPassages,
  linesSaying,
  linkedAnswer,
  passagesOf,
  queryFor,
  ranked,
  retrieve,
  searchWords,
  type Space,
  tokensIn,
} from './retrieve'

function hit(path: string, line: number, text: string, ranges = [{ from: 0, to: 1 }]): Hit {
  return { path, name: path.split('/').pop() ?? path, line, text, ranges }
}
describe('the words a question is searched by', () => {
  test('leave the grammar out, in English and in German', () => {
    expect(searchWords('Where do herons stand in the winter?')).toEqual(['herons', 'stand', 'winter'])
    expect(searchWords('Wo stehen die Reiher im Winter?')).toEqual(['stehen', 'reiher', 'winter'])
  })
  test('keep the longest when there are too many, in the order they were asked', () => {
    expect(searchWords('ab cd efgh ijklmn op qrs', 3)).toEqual(['efgh', 'ijklmn', 'qrs'])
  })
  test('are one of each and split on any script’s own punctuation', () => {
    expect(searchWords('kestrel, Kestrel; kestrel!')).toEqual(['kestrel'])
    expect(searchWords('Ποιος πετάει; ώρα')).toEqual(['ποιος', 'πετάει', 'ώρα'])
  })
  test('ask for nothing where the question is nothing but grammar', () => {
    expect(searchWords('what is it?')).toEqual([])
  })
  test('go to the space as any of them, folded', () => {
    expect(queryFor(['one', 'two'])).toEqual({
      kind: 'any',
      of: [
        { kind: 'text', text: 'one', fold: true },
        { kind: 'text', text: 'two', fold: true },
      ],
    })
  })
})
describe('the notes a search found, ranked', () => {
  test('put a note that says the rare word above one that says only the common one', () => {
    const hits = [
      hit('/s/a.md', 1, 'the heron stands'),
      hit('/s/b.md', 1, 'the heron'),
      hit('/s/c.md', 1, 'the heron'),
      hit('/s/d.md', 4, 'a kestrel hovers'),
    ]
    const order = ranked(hits, ['heron', 'kestrel']).map((one) => one.path)
    expect(order[0]).toBe('/s/d.md')
  })
  test('count a word in a note’s own name twice', () => {
    const hits = [hit('/s/Kestrels.md', 0, 'nothing here', []), hit('/s/other.md', 3, 'kestrels')]
    expect(ranked(hits, ['kestrels'])[0]?.path).toBe('/s/Kestrels.md')
  })
  test('break ties by lines, then by path, so the same question picks the same notes', () => {
    const hits = [hit('/s/b.md', 1, 'wind'), hit('/s/a.md', 1, 'wind'), hit('/s/c.md', 1, 'wind')]
    hits.push(hit('/s/c.md', 5, 'wind again'))
    expect(ranked(hits, ['wind']).map((one) => one.path)).toEqual(['/s/c.md', '/s/a.md', '/s/b.md'])
  })
  test('leave a paper to the Search panel and a name match without lines', () => {
    const paper = { ...hit('/s/p.pdf', 0, 'wind'), page: 3 }
    const named = hit('/s/Wind.md', 0, '', [])
    const found = ranked([paper, named], ['wind'])
    expect(found.map((one) => one.path)).toEqual(['/s/Wind.md'])
    expect(found[0]?.lines).toEqual([])
  })
})
describe('the passages of a note', () => {
  const note = (text: string) => ({ path: 'n.md', name: 'n', text })
  const lines = (count: number) => Array.from({ length: count }, (_, at) => `line ${at}`)
  test('are the matching lines and three either side, and nothing else', () => {
    const text = lines(30).join('\n')
    const [one, ...rest] = passagesOf(note(text), [15], 1000)
    expect(rest).toEqual([])
    expect(one?.line).toBe(15)
    expect(one?.text.split('\n')).toEqual(lines(30).slice(12, 19))
  })
  test('join runs that touch and keep runs that do not apart, each with its own line', () => {
    const text = lines(40).join('\n')
    const found = passagesOf(note(text), [5, 8, 30], 1000)
    expect(found.map((one) => one.line)).toEqual([5, 30])
    expect(found[0]?.text.split('\n')).toEqual(lines(40).slice(2, 12))
  })
  test('are the head of the note, past its front matter, where nothing matched', () => {
    const text = '---\ntags: [a]\n---\n# Title\n\nFirst words.'
    const [one] = passagesOf(note(text), [], 1000)
    expect(one?.line).toBe(3)
    expect(one?.text).toBe('# Title\n\nFirst words.')
  })
  test('stay within their budget, cut at a line', () => {
    const text = lines(400).join('\n')
    const found = passagesOf(note(text), [], 50)
    expect(tokensIn(found.map((one) => one.text).join(''))).toBeLessThanOrEqual(50)
    expect(found[0]?.text.endsWith('line')).toBe(false)
  })
  test('and an excerpt is cut at a line rather than in a word, and says so', () => {
    expect(excerpt('short', 10)).toBe('short')
    expect(excerpt('aaaa\nbbbb\ncccc\ndddd', 3)).toBe(
      'aaaa\nbbbb\n(Cut off here: this is the first 9 of 19 characters.)',
    )
  })
})
describe('the note in front', () => {
  test('goes whole while it is short, citing the first line the question names', () => {
    const text = '# Herons\n\nA heron stands still.\n'
    const [one, ...rest] = frontPassages({ path: 'h.md', name: 'Herons', text }, ['stands'])
    expect(rest).toEqual([])
    expect(one?.text).toBe('# Herons\n\nA heron stands still.')
    expect(one?.line).toBe(2)
  })
  test('goes as its passages about the question where it is long', () => {
    const long = Array.from({ length: 2000 }, (_, at) => `filler ${at}`)
    long[1500] = 'the kestrel faces the wind'
    const found = frontPassages({ path: 'l.md', name: 'L', text: long.join('\n') }, ['kestrel'])
    expect(found).toHaveLength(1)
    expect(found[0]?.line).toBe(1500)
    expect(found[0]?.text).not.toContain('filler 0')
  })
  test('and says nothing for a note with no words past its front matter', () => {
    expect(frontPassages({ path: 'e.md', name: 'E', text: '---\na: b\n---\n' }, ['a'])).toEqual([])
  })
  test('is found line by line, folded', () => {
    expect(linesSaying('One\nTWO two\nthree', ['two'])).toEqual([1])
    expect(linesSaying('anything', [])).toEqual([])
  })
})
describe('the citations in an answer', () => {
  const heron = { path: 'Birds/Herons.md', name: 'Herons' }
  const birds = [heron, { path: 'Kestrels.md', name: 'Kestrels' }]
  const named = (one: { name: string }) => one.name
  test('become links the panel answers, for the passages it was given and no others', () => {
    expect(citationLinks('It is so [1]. And so [2, 3]. Not [9].', 3)).toBe(
      'It is so [1](#cite-1). And so [2](#cite-2)[3](#cite-3). Not [9].',
    )
  })
  test('are left alone in code, in a footnote and in a link of the answer’s own', () => {
    const answer = 'Use `list[1]` and\n```\nx[2]\n```\nsee[^1] and [1](https://x)'
    expect(citationLinks(answer, 3)).toBe(answer)
  })
  test.each([
    '~~~\nx[1]\n~~~\nand',
    '- a\n\n  ~~~ts\n  x[1]\n  ~~~\n\nand',
    '````\n```\nx[1]\n```\ny[1]\n````\nand',
    '~~~\nstill being written\nx[1]',
    'so\n$$\nx[1]\n$$\nand',
  ])('are no citations in the code of %j', (answer) => {
    expect(citationLinks(answer, 1)).toBe(answer)
    expect(citedIn(answer, 1)).toEqual([])
    expect(linkedAnswer(answer, birds)).toBe(answer)
  })
  test.each([
    '- the ` key [1]\n- the ` key [2]',
    '> - the ` key [1]\n> - the ` key [2]',
    '## the ` key [1]\nthe ` key [2]',
    '| Mark | Use |\n|---|---|\n| ` | code [1] |\n| `x` | y [2] |',
    '| a ` [1] | ` b [2] |\n|---|---|',
  ])('are read in each block of %j, whatever mark the block before it left open', (answer) => {
    expect(citedIn(answer, 2)).toEqual([1, 2])
  })
  test('are read over the lines of one paragraph, as its code is', () => {
    expect(citedIn('the `a\nb[1]` c [2]', 2)).toEqual([2])
    expect(linkedAnswer('About Herons\n[1] and so on.', birds, named)).toBe('About Herons and so on.')
  })
  test('are read back in the order first cited, once each', () => {
    expect(citedIn('b [2] a [1] b again [2][3] `[1]`', 2)).toEqual([2, 1])
  })
  test('become wikilinks once the answer leaves the panel, the same one once', () => {
    expect(linkedAnswer('Still [1][1]. Hovers [2]. Nothing [7].', birds)).toBe(
      'Still [[Birds/Herons|Herons]]. Hovers [[Kestrels]]. Nothing [7].',
    )
  })
  test('name the notes alone where a link would not reach them, once in a row', () => {
    expect(linkedAnswer('Still [1][1]. Hovers [2] [2]. Both [1, 2]. Nothing [7].', birds, named)).toBe(
      'Still Herons. Hovers Kestrels. Both Herons Kestrels. Nothing [7].',
    )
  })
  test('leave the words alone where a short name cited is said in them', () => {
    const sources = [{ path: 'an.md', name: 'an' }]
    expect(linkedAnswer('A banana, an an apple [1] [1].', sources, named)).toBe('A banana, an an apple an.')
  })
  test('fold a name cited right after the answer says it', () => {
    const sources = [heron, { path: 'Japan.md', name: 'an' }]
    expect(linkedAnswer('About Herons [1]. In Japan [2].', sources, named)).toBe('About Herons. In Japan an.')
  })
})
describe('asking the space', () => {
  function spaceOf(notes: Record<string, string>, extra: Partial<Space> = {}) {
    const asked: { excluded: readonly string[] }[] = []
    const search: NonNullable<Space['search']> = (_root, query, _most, excluded) => {
      asked.push({ excluded })
      const words = query.kind === 'any' ? query.of.flatMap((one) => ('text' in one ? [one.text] : [])) : []
      const hits: Hit[] = []
      for (const [path, text] of Object.entries(notes)) {
        if (excluded.includes(path)) continue
        text.split('\n').forEach((line, at) => {
          if (words.some((word) => line.toLowerCase().includes(word))) {
            hits.push(hit(`/s/${path}`, at, line))
          }
        })
      }
      return Promise.resolve({ ended: 'whole', hits })
    }
    const space: Space = {
      root: '/s',
      excluded: [],
      relative: (path) => (path.startsWith('/s/') ? path.slice(3) : null),
      read: (path) => Promise.resolve(notes[path.slice(3)] ?? null),
      search,
      ...extra,
    }
    return { space, asked }
  }
  test('sends the note in front first, then the space’s passages, never the front twice', async () => {
    const { space } = spaceOf({
      'Herons.md': '# Herons\n\nA heron stands in the wind.',
      'Kestrels.md': '# Kestrels\n\nA kestrel faces the wind.',
    })
    const front = {
      path: 'Herons.md',
      name: 'Herons',
      text: '# Herons\n\nA heron stands in the wind.',
    }
    const found = await retrieve('Which way does the wind blow?', space, front)
    expect(found.map((one) => one.path)).toEqual(['Herons.md', 'Kestrels.md'])
    expect(found[1]?.name).toBe('Kestrels')
  })
  test('names a passage of a file by the name it shows, and keeps its path for the model', async () => {
    const { space } = spaceOf({ 'Wind.term': 'the wind log', 'Gusts.canvas': 'wind on a board' })
    const found = await retrieve('wind', space, null)
    expect(found.map((one) => [one.path, one.name]).sort()).toEqual([
      ['Gusts.canvas', 'Gusts'],
      ['Wind.term', 'Wind'],
    ])
  })
  test('hands the search what the space leaves out, which is how the archive stays out', async () => {
    const { space, asked } = spaceOf({ 'Old.md': 'a secret roost', 'New.md': 'a roost' }, { excluded: ['Old.md'] })
    const found = await retrieve('Where is the roost?', space, null)
    expect(asked[0]?.excluded).toEqual(['Old.md'])
    expect(found.map((one) => one.path)).toEqual(['New.md'])
  })
  test('asks nothing of the space for a question of nothing but grammar', async () => {
    const { space, asked } = spaceOf({ 'A.md': 'what is it' })
    expect(await retrieve('What is it?', space, null)).toEqual([])
    expect(asked).toEqual([])
  })
  test('goes with what has arrived once the deadline passes', async () => {
    const { space } = spaceOf({ 'Early.md': 'wind early', 'Late.md': 'wind late' })
    const waits: unknown[] = []
    const late: NonNullable<Space['search']> = (_root, _query, _most, _excluded, within) => {
      waits.push(within)
      return Promise.resolve({ ended: 'unread', some: [hit('/s/Early.md', 0, 'wind')] })
    }
    const found = await retrieve('wind', { ...space, search: late }, null)
    expect(found.map((one) => one.path)).toEqual(['Early.md'])
    expect(waits).toEqual([1500])
  })
  test('keeps within its budget however much the space says', async () => {
    const notes: Record<string, string> = {}
    for (let at = 0; at < 20; at++) notes[`n${at}.md`] = Array(200).fill('wind words here').join('\n')
    const { space } = spaceOf(notes)
    const found = await retrieve('wind', space, null)
    const spent = found.reduce((sum, one) => sum + tokensIn(one.text), 0)
    expect(found.length).toBeLessThanOrEqual(10)
    expect(spent).toBeLessThanOrEqual(3000)
  })
})
