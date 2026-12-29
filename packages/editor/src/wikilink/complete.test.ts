// @vitest-environment jsdom
import {
  CompletionContext,
  type CompletionResult,
  completionStatus,
  currentCompletions,
  startCompletion,
} from '@codemirror/autocomplete'
import type { EditorView } from '@codemirror/view'
import { namedBlock } from '@orden/markdown/block-names'
import '@orden/markdown/eager'
import { sectionOf } from '@orden/markdown/sections'
import { describe, expect, test, vi } from 'vitest'
import { calls } from '../../../../scripts/growth'
import { noteState, noteView, shown, typed } from '../../test/notes'
import { loadCompletion } from '../modes'
import { tagCompletions } from '../tags'
import { offeredBlocks, wikilinkCompletions } from './complete'
import { about, linkNameAt, type LinkWrite, type PlacedIndex, type NoteRef } from './notes'

const ENDING = /\.(?:md|canvas\.md)$/
function note(path: string, headings: string[] = [], more: Partial<NoteRef> = {}): NoteRef {
  const file = path.split('/').pop() ?? path
  return { path, name: file.replace(ENDING, (end) => end.slice(0, -3)), headings, blocks: [], aliases: [], ...more }
}
const space = (notes: NoteRef[], more: Partial<PlacedIndex> = {}): PlacedIndex => ({
  notes,
  files: [],
  path: 'One.md',
  source: () => 'names',
  read: () => Promise.resolve(null),
  ...more,
})
const reading = (words: string, path = 'Plan.md', more: Partial<PlacedIndex> = {}) =>
  space([note(path)], { read: () => Promise.resolve(words), ...more })
const holding = (path: string, line: number, text: string, id: string | null = null) =>
  vi.fn(() => Promise.resolve([{ path, line, text, id }]))
const offered = async (marked: string, notes: PlacedIndex): Promise<CompletionResult | null> => {
  const state = noteState(marked, { notes })
  return await wikilinkCompletions(new CompletionContext(state, state.selection.main.head, false))
}
const rows = (found: CompletionResult | null) =>
  (found?.options ?? []).map((one) => [one.displayLabel ?? one.label, one.detail].filter(Boolean).join(' in '))
interface Picking {
  write?: (target: LinkWrite) => string
  name?: (view: EditorView, path: string, line: number) => string | null
}
async function picked(marked: string, notes: PlacedIndex, label: string, picking: Picking = {}): Promise<string> {
  const { write, name = (_view, path, line) => `${path.replace(/\W/g, '')}-${line}` } = picking
  const view: EditorView = noteView(marked, {
    notes,
    nameBlock: (path, line) => Promise.resolve(name(view, path, line)),
    ...(write ? { writeLink: write } : {}),
  })
  const { head } = view.state.selection.main
  const found = await wikilinkCompletions(new CompletionContext(view.state, head, false))
  const row = found?.options.find((one) => (one.detail ? `${one.label} in ${one.detail}` : one.label) === label)
  if (!found || typeof row?.apply !== 'function') throw new Error(`no row for ${label} in ${rows(found).join()}`)
  row.apply(view, row, found.from, head)
  await new Promise((settle) => setTimeout(settle))
  return shown(view.state)
}
const PLAN = note('Plan.md', ['Today', 'The plan for Monday'], { blocks: ['a1b2c3'] })
const SPARK = note('ideas/Spark.md', ['Sparks'], { blocks: ['b2c3d4'], aliases: ['The spark'] })
const SPACE = space([PLAN, SPARK])
const BOARD = note('Board.canvas', ['Top'], { blocks: ['b0a4d1'], aliases: ['Pinboard'] })
const FILES = space([BOARD, note('links/Site.url', ['Away']), note('ideas/Ideas.canvas.md')])
const OLD = space([
  note('Old.md', ['Summary'], { blocks: ['abc'], archived: true }),
  note('New.md', ['Summary'], { blocks: ['abd'] }),
])
describe('the rows offered', () => {
  test.each<[string, PlacedIndex, string[]]>([
    ['[[‸', SPACE, ['Plan', 'Spark in ideas', 'The spark in Spark']],
    ['[[Plan#‸', SPACE, ['Today', 'The plan for Monday']],
    ['[[##‸', SPACE, ['Today in Plan', 'The plan for Monday in Plan', 'Sparks in Spark']],
    ['[[##pln‸', SPACE, ['The plan for Monday in Plan']],
    ['[[^^‸', SPACE, ['^a1b2c3 in Plan', '^b2c3d4 in Spark']],
    ['[[Plan#^‸', reading('first block\n\nsecond block\n'), ['first block', 'second block']],
    ['```py\ngrid = [[‸\n```\n', SPACE, []],
    ['[[Über‸', space([note('U\u0308bersicht.md'), PLAN]), ['Übersicht']],
    ['[[‸', FILES, ['Board', 'Pinboard in Board', 'Site in links', 'Ideas.canvas in ideas']],
    ['[[Board.can‸', FILES, ['Board']],
    ['[[##‸', FILES, ['Top in Board', 'Away in Site']],
    ['[[^^‸', FILES, ['^b0a4d1 in Board']],
    ['[[Ol‸', OLD, []],
    ['[[Old‸', OLD, ['Old in Archived']],
    ['[[##Summ‸', OLD, ['Summary in New']],
    ['[[^^ab‸', OLD, ['^abd in New']],
    ['[[Gym#‸', space([note('Gym.md', ['3a. [Raise](https://x.dev) with **care**'])]), ['3a. Raise with care']],
  ])('for %j', async (marked, notes, wanted) => {
    expect(rows(await offered(marked, notes)).sort()).toEqual([...wanted].sort())
  })
  test('the headings and named blocks of a space come without reading a note, forty at most', async () => {
    const read = vi.fn(() => Promise.resolve(null))
    const searchBlocks = vi.fn(() => Promise.resolve([]))
    const many = Array.from({ length: 200 }, (_, at) => note(`${at}.md`, ['A heading'], { blocks: [`h${at}`] }))
    for (const marked of ['[[##head‸', '[[^^h‸'])
      expect((await offered(marked, space(many, { read, searchBlocks })))?.options).toHaveLength(40)
    expect(read).not.toHaveBeenCalled()
    expect(searchBlocks).not.toHaveBeenCalled()
  })
  test('blocks are looked for in the space from two letters on, but for those of this note', async () => {
    const searchBlocks = holding('ideas/Spark.md', 4, 'the second half of the plan')
    expect(rows(await offered('[[^^plan‸', { ...SPACE, searchBlocks }))).toEqual([
      'the second half of the plan in Spark',
    ])
    expect(searchBlocks.mock.calls).toEqual([['plan', 40]])
    expect(rows(await offered('[[^^half‸', { ...SPACE, path: 'ideas/Spark.md', searchBlocks }))).toEqual([])
  })
  test.each([
    [
      '[[Meeting‸',
      'Meeting in Templates',
      (at: number) => note(`Meetings/${at} Standup.md`),
      note('Templates/Meeting.md'),
    ],
    ['[[Plan‸', 'Plan', (at: number) => note(`Archive/Planning ${at}.md`), note('Plan.md')],
    ['[[##Plans‸', 'Plans in Plan', (at: number) => note(`${at}.md`, [`Plans for ${at}`]), note('Plan.md', ['Plans'])],
    [
      '[[^^step‸',
      '^step in S',
      (at: number) => note(`${at}.md`, [], { blocks: [`step${at}`] }),
      note('S.md', [], { blocks: ['step'] }),
    ],
  ])('%s offers %s, however many others match', async (marked, wanted, other, one) => {
    const many = Array.from({ length: 45 }, (_, at) => other(at + 10))
    expect(rows(await offered(marked, space([...many, one])))).toContain(wanted)
  })
  test('and so do tags', () => {
    const tags = Array.from({ length: 45 }, (_, at) => ({ tag: `work${at}`, notes: 9 }))
    const state = noteState('See #work‸', { notes: space([], { tags: [...tags, { tag: 'work', notes: 1 }] }) })
    expect(rows(tagCompletions(new CompletionContext(state, 9, false)))).toContain('work in 1')
  })
  test.each(['<!--\nold\n\nmore\n-->', '%%\nold\n%%', '%%\n```js\nold()\n```\n%%', '<!--\n```js\nold()\n```\n-->'])(
    'a block commented out as %j is not offered',
    (comment) => {
      const blocks = offeredBlocks(`Call the bank\n\n${comment}\n\nPay rent\n`)
      expect(blocks.map((block) => block.text)).toEqual(['Call the bank', 'Pay rent'])
    },
  )
  test.each([
    ['[[a‸', 30],
    ['[[##e‸', 50],
    ['[[^^s‸', 30],
  ])(
    '%s looks at each of 3,000 notes a few times',
    async (marked, most) => {
      const words = ['Meeting', 'Project', 'Plan', 'Journal', 'Idea', 'Reading', 'Travel', 'Health']
      const many = Array.from({ length: 3000 }, (_, at) =>
        note(`${words[(at * 3) % 8]}/${words[at % 8]} ${at}.md`, ['Agenda', 'Next steps'], { blocks: [`step${at}`] }),
      )
      const made = await calls(() => offered(marked, space(many)))
      expect(made / many.length).toBeLessThan(most)
    },
    60_000,
  )
  test.each([
    ['[[Groceries#‸', '^', 'milk'],
    ['[[Groceries#^‸', 'mil', 'milk'],
    ['[[‸', 'Projects/Pl', 'Plan in Projects'],
    ['[[Bo‸', "b's", 'Bob’s trip'],
    ['[[Bob’s trip#Wh‸', "at's", 'What’s next'],
  ])('%s keeps its list open while %s is typed', async (marked, words, wanted) => {
    await loadCompletion()
    const notes = [
      note('Groceries.md', ['Groceries']),
      note('Projects/Plan.md'),
      note('Archive/Plan.md'),
      note('Bob’s trip.md', ['What’s next']),
    ]
    const view = noteView(marked, { notes: space(notes, { read: () => Promise.resolve('# Groceries\n\n- milk\n') }) })
    startCompletion(view)
    await expect.poll(() => completionStatus(view.state)).toBe('active')
    for (const letter of words) {
      typed(view, letter)
      await expect.poll(() => completionStatus(view.state)).not.toBe('pending')
    }
    const labels = () =>
      currentCompletions(view.state).map((one) => [one.label, one.detail].filter(Boolean).join(' in '))
    await expect.poll(labels).toContain(wanted)
  })
})
describe('a row picked', () => {
  const FIRST = reading('first para\n\n## Tasks ##\n- Buy milk ^b2c3d4\n', 'Plan.md')
  test.each<[string, PlacedIndex, string, string]>([
    ['[[Spa‸', SPACE, 'Spark in ideas', '[[Spark]]‸'],
    ['[[Boa‸', FILES, 'Board.canvas', '[[Board.canvas]]‸'],
    ['[[Spark#Spa‸', SPACE, 'Sparks', '[[Spark#Sparks]]‸'],
    ['[[##pln‸', SPACE, 'The plan for Monday in Plan', '[[Plan#The plan for Monday]]‸'],
    ['[[##pln‸]]', SPACE, 'The plan for Monday in Plan', '[[Plan#The plan for Monday]]‸'],
    ['[[^^a1b‸', SPACE, '^a1b2c3 in Plan', '[[Plan#^a1b2c3]]‸'],
    ['[[Plan#^‸', FIRST, 'first para', '[[Plan#^Planmd-0]]‸'],
    ['[[Plan#^‸', FIRST, 'Tasks ##', '[[Plan#Tasks]]‸'],
    ['[[Plan#^‸', FIRST, 'Buy milk', '[[Plan#^b2c3d4]]‸'],
    ['[[#Tod‸', { ...SPACE, path: 'Plan.md' }, 'Today', '[[#Today]]‸'],
    [
      '[[Road‸',
      space([note('P/Project.md', [], { aliases: ['Roadmap'] }), note('Roadmap.md')]),
      'Roadmap in Project',
      '[[Project|Roadmap]]‸',
    ],
    ['see [[Spa‸rk]] now', SPACE, 'Spark in ideas', 'see [[Spark]]‸ now'],
    ['[[Pl‸xx#Today]]', SPACE, 'Plan', '[[Plan#Today]]‸'],
    ['[[Pl‸an|the plan]]', SPACE, 'Plan', '[[Plan|the plan]]‸'],
    ['[[Pl‸an\\|the plan]]', SPACE, 'Plan', '[[Plan\\|the plan]]‸'],
    ['[[Plan#To‸|alias]]', SPACE, 'Today', '[[Plan#Today|alias]]‸'],
    ['see [[Pla‸ and [[Spark]]', SPACE, 'Plan', 'see [[Plan]]‸ and [[Spark]]'],
  ])('%j', async (marked, notes, label, wanted) => {
    expect(await picked(marked, notes, label)).toBe(wanted)
  })
  test.each<[string, string, string | null, string, string]>([
    ['the second half', '[[^^second‸', null, 'words\n', '[[Spark#^ideasSparkmd-1]]‸'],
    ['already named', '[[^^already‸', 'zz9', 'words\n', '[[Spark#^zz9]]‸'],
    ['## Tasks', '[[^^tasks‸', null, 'words\n## Tasks\n', '[[Spark#Tasks]]‸'],
    ['# install deps', '[[^^install‸', null, '```bash\n# install deps\n```\n', '[[Spark#^ideasSparkmd-1]]‸'],
  ])('that a search found as %j', async (text, marked, id, words, wanted) => {
    const found = { searchBlocks: holding('ideas/Spark.md', 1, text, id), read: () => Promise.resolve(words) }
    expect(await picked(marked, { ...SPACE, ...found }, `${text} in Spark`)).toBe(wanted)
  })
  const spelled = ({ name, path, from, fragment }: LinkWrite) => `[${name}](${path}|${from}|${fragment ?? ''})`
  const TWO = [note('Docs.md'), note('x/Docs.url')]
  test.each<[string, PlacedIndex, string, string]>([
    ['[[Spa‸', SPACE, 'Spark in ideas', '[Spark](ideas/Spark.md|One.md|)‸'],
    ['[[spa‸', SPACE, 'The spark in Spark', '[The spark](ideas/Spark.md|One.md|)‸'],
    ['[[##spk‸', SPACE, 'Sparks in Spark', '[Spark](ideas/Spark.md|One.md|Sparks)‸'],
    ['[[^^b2c‸', SPACE, '^b2c3d4 in Spark', '[Spark](ideas/Spark.md|One.md|^b2c3d4)‸'],
    ['[[#Tod‸', { ...SPACE, path: 'Plan.md' }, 'Today', '[](Plan.md|Plan.md|Today)‸'],
    ['[[Doc‸', space(TWO, { path: 'x/One.md' }), 'Docs', '[/Docs](Docs.md|x/One.md|)‸'],
    ['[[Doc‸', space(TWO), 'Docs.url in x', '[x/Docs.url](x/Docs.url|One.md|)‸'],
    ['[[Rep‸', space([note('Report.pdf.md')]), 'Report.pdf', '[Report.pdf.md](Report.pdf.md|One.md|)‸'],
    ['---\nup: [[Pl‸\n---\n', SPACE, 'Plan', "---\nup: '[Plan](Plan.md|One.md|)'‸\n---\n"],
    ['---\nup:\n  - [[Pl‸\n---\n', SPACE, 'Plan', "---\nup:\n  - '[Plan](Plan.md|One.md|)'‸\n---\n"],
    [
      '---\nup: "see [[Sa‸ later"\n---\n',
      space([note('Say "hi".md')]),
      'Say "hi"',
      '---\nup: "see [Say \\"hi\\"](Say \\"hi\\".md|One.md|)‸ later"\n---\n',
    ],
    ['---\na: 1\n---\nup: [[Pl‸\n', SPACE, 'Plan', '---\na: 1\n---\nup: [Plan](Plan.md|One.md|)‸\n'],
  ])('%j hands the app what it spells the link with', async (marked, notes, label, wanted) => {
    expect(await picked(marked, notes, label, { write: spelled })).toBe(wanted)
  })
  test('a wikilink in front matter needs no quotes', async () => {
    expect(await picked('---\nup: [[Pl‸\n---\n', SPACE, 'Plan')).toBe('---\nup: [[Plan]]‸\n---\n')
  })
  test('one of two notes that share a name is written to reach the one picked', async () => {
    const notes = [note('Plan.md'), note('ideas/Plan.md'), note('Board.canvas'), note('ideas/Board.canvas')]
    const here = space(notes, { path: 'ideas/One.md' })
    expect(notes.map((one) => about(here, one).name)).toEqual(['/Plan', 'Plan', '/Board.canvas', 'Board.canvas'])
    const state = noteState('', { notes: space([...notes, note('Ideas.md')], { path: null }) })
    expect(linkNameAt(state, 'ideas/Plan.md')).toBe('ideas/Plan')
    expect(linkNameAt(state, 'Ideas.md')).toBe('Ideas')
    expect(linkNameAt(state, 'Gone.md')).toBeNull()
  })
  test('after an alias carries the name that says which file', async () => {
    const twice = [note('A/P.md', ['Goals']), note('B/P.md', ['Goals'], { aliases: ['Roadmap'] })]
    const write = ({ name, file }: LinkWrite) => `${name}|${file ?? ''}`
    expect(await picked('[[Roadmap#Go‸', space(twice, { path: 'A/J.md' }), 'Goals', { write })).toBe('Roadmap|B/P‸')
  })
})
describe('a block named as its link is picked', () => {
  const naming = (typing = '') => ({
    name(view: EditorView, _path: string, line: number) {
      const was = view.state.doc.toString()
      const named = namedBlock(was, line, () => 'abc')
      if (!named) return null
      let same = 0
      while (same < was.length && was[same] === named.source[same]) same++
      const insert = named.source.slice(same, same + named.source.length - was.length)
      view.dispatch({
        changes: [
          { from: same, insert },
          { from: was.length, insert: typing },
        ],
      })
      return named.id
    },
  })
  test.each([
    ['first block\n\nsee [[#^‸', 'first block', '', 'first block ^abc\n\nsee [[#^abc]]‸'],
    ['first block\n[[#^‸', 'first block', '', 'first block\n[[#^abc]]‸ ^abc'],
    ['one\ntwo [[#^‸\nthree', 'one', '', 'one\ntwo [[#^abc]]‸\nthree ^abc'],
    ['second block\n\n[[#^a]] [[#^‸', 'second block', '', 'second block ^abc\n\n[[#^a]] [[#^abc]]‸'],
    ['first block\n\n[[#^‸', 'first block', ' and', 'first block ^abc\n\n[[#^abc]]‸ and'],
  ])('in %j, %j is linked where the link was typed', async (marked, label, typing, wanted) => {
    const notes = reading(marked.replace('‸', ''), 'One.md')
    expect(await picked(marked, notes, label, naming(typing))).toBe(wanted)
  })
  test.each([
    ['# Groceries\n\n- milk\n- eggs\n- bread\n', 'milk', '- milk'],
    ['Shopping:\n- milk\n- eggs\n', 'milk', '- milk'],
    ['- milk from the\n  corner shop\n- eggs\n- bread\n', 'eggs', '- eggs'],
    ['- milk from the\n  corner shop ^milk\n- eggs\n', 'eggs', '- eggs'],
  ])('of %j, the item %j is what its link shows', async (words, label, wanted) => {
    let source = words
    const name = (_view: EditorView, _path: string, line: number) => {
      const named = namedBlock(source, line, () => 'abc')
      source = named?.source ?? source
      return named?.id ?? null
    }
    const link = await picked('[[Plan#^‸', reading(words), label, { name })
    expect(sectionOf(source, { heading: null, block: /\^([\w-]+)/u.exec(link)?.[1] ?? '' })).toBe(wanted)
  })
})
