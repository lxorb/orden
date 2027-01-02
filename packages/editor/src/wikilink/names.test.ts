// @vitest-environment jsdom
import { describe, expect, test } from 'vitest'
import { noteState } from '../../test/notes'
import { jumpAt } from './follow'
import { noteLinks } from './note-links'
import type { LinkWrite, PlacedIndex, NoteRef } from './notes'

const NOTE = /\.(?:md|url)$/
const note = (path: string, aliases: string[] = []): NoteRef => ({
  path,
  name: (path.split('/').pop() ?? path).replace(/\.[^.]+$/, ''),
  headings: [],
  blocks: [],
  aliases,
})
const space = (from: string | null, held: (string | NoteRef)[]): PlacedIndex => {
  const paths = held.filter((one) => typeof one === 'string')
  return {
    notes: held.flatMap((one) => (typeof one !== 'string' ? [one] : NOTE.test(one) ? [note(one)] : [])),
    files: paths.filter((path) => !path.endsWith('.md')),
    path: from,
    source: () => 'names',
    read: () => Promise.resolve(null),
  }
}
const reached = (index: PlacedIndex, link: string) =>
  jumpAt(noteState(`see ${link}`, { notes: index }), 'see '.length + 3)?.path

const PLANS = ['Plan.md', 'ideas/Plan.md', 'ideas/Spark.md']
const ROADS = ['Road.md', 'B/Road.md', 'X/B/Road.md', 'paper.pdf', 'B/paper.pdf', 'pic.png', 'B/pic.png']
const COMPOSED = 'Übersicht'
const DECOMPOSED = 'U\u0308bersicht'
describe('the file a link reaches', () => {
  test.each<[string, string | null, (string | NoteRef)[], Record<string, string | null>]>([
    [
      'by its whole path, the end of it, in any case, or not at all',
      'Plan.md',
      PLANS,
      { 'ideas/Plan': 'ideas/Plan.md', 'ideas/Plan.md': 'ideas/Plan.md', sPaRk: 'ideas/Spark.md', Nowhere: null },
    ],
    ['the one beside the note', 'ideas/Notes.md', PLANS, { Plan: 'ideas/Plan.md' }],
    ['else the one nearest the top', 'Elsewhere.md', ['deep/Plan.md', 'Plan.md'], { Plan: 'Plan.md' }],
    [
      'by a slash from the top alone',
      'B/x.md',
      ROADS,
      {
        Road: 'B/Road.md',
        '/Road': 'Road.md',
        '/Road.md': 'Road.md',
        '/B/Road': 'B/Road.md',
        '//Road': null,
        '/paper.pdf': 'paper.pdf',
        '/B/paper.pdf': 'B/paper.pdf',
        '//paper.pdf': null,
      },
    ],
    ['by a slash from no other folder', 'B/x.md', ['X/Road.md', 'B/a.pdf'], { '/Road': null, '/a.pdf': null }],
    [
      'a website by its name, unless a note has it',
      null,
      ['Svelte docs.url', 'Plan.url', 'Plan.md'],
      { 'svelte DOCS': 'Svelte docs.url', 'Svelte docs.url': 'Svelte docs.url', Plan: 'Plan.md' },
    ],
    [
      'however its letters are composed',
      null,
      [`ideas/${DECOMPOSED}.md`, `${DECOMPOSED}.pdf`],
      { [COMPOSED]: `ideas/${DECOMPOSED}.md`, [`${COMPOSED}.pdf`]: `${DECOMPOSED}.pdf` },
    ],
    [
      'and the other way round',
      null,
      [`${COMPOSED}.md`, `${COMPOSED}.pdf`],
      { [DECOMPOSED]: `${COMPOSED}.md`, [`${DECOMPOSED}.pdf`]: `${COMPOSED}.pdf` },
    ],
    [
      'by a name it answers to, unless a file has it, the nearest first',
      'here/Note.md',
      [note('far/Plan.md', ['Roadmap', 'Spark']), note('here/Other.md', ['Roadmap']), 'Spark.md'],
      { roadmap: 'here/Other.md', Spark: 'Spark.md', Rope: null },
    ],
    [
      'a PDF under the name its pages gave it, the one beside the note first, then a file with the name itself',
      'B/x.md',
      ['a.pdf', 'B/a.pages', 'B/a.pages.pdf', 'C/Übung.pages.pdf', 'C/b.pages', 'c.pages.pdf', 'C/D/c.pdf'],
      {
        'a.pdf': 'B/a.pages.pdf',
        'c.pdf': 'C/D/c.pdf',
        'B/A.PDF': 'B/a.pages.pdf',
        '/B/a.pdf': 'B/a.pages.pdf',
        'a.pages.pdf': 'B/a.pages.pdf',
        'übung.pdf': 'C/Übung.pages.pdf',
        'b.pdf': null,
        'a.pages.pages.pdf': null,
      },
    ],
    ['a file beside the note', 'Trips/Paris.md', ['Home/c.jpg', 'Trips/c.jpg'], { 'c.jpg': 'Trips/c.jpg' }],
    ['or the first of them', 'Notes/x.md', ['Trips/c.jpg', 'Home/c.jpg', 'A/B/c.jpg'], { 'c.jpg': 'Home/c.jpg' }],
    [
      'a file no tab opens, but a note of that name first',
      null,
      ['shot.png', note('v1.2.md'), 'v1.2'],
      { 'shot.png': 'shot.png', 'v1.2': 'v1.2.md', 'missing.pdf': null },
    ],
  ])('a wikilink: %s', (_what, from, held, links) => {
    const index = space(from, held)
    const found = Object.keys(links).map((target) => [target, reached(index, `[[${target}]]`)])
    expect(Object.fromEntries(found)).toEqual(links)
  })
  test.each<[string, string, string[], Record<string, string | null>]>([
    [
      'a PDF under the name its pages gave it',
      'B/x.md',
      ['B/a.pages.pdf', 'C/b.pages.pdf', 'C/b.pdf'],
      { 'a.pdf': 'B/a.pages.pdf', '../B/a.pdf': 'B/a.pages.pdf', '/a.pdf': null, '../C/b.pdf': 'C/b.pdf' },
    ],
    [
      'folded against the note it stands in',
      'ideas/Deep/Note.md',
      ['ideas/Spark.md', 'Plan.md', 'files/spec.docx'],
      {
        '../Spark.md': 'ideas/Spark.md',
        '../../Plan.md': 'Plan.md',
        './Nothing.md': null,
        '../../files/spec.docx': 'files/spec.docx',
      },
    ],
    [
      'before a namesake, and a slash starts at the top',
      'B/x.md',
      ROADS,
      {
        'Road.md': 'B/Road.md',
        '../Road.md': 'Road.md',
        '/Road.md': 'Road.md',
        '/B/Road.md': 'B/Road.md',
        '/pic.png': 'pic.png',
        'pic.png': 'B/pic.png',
      },
    ],
    [
      'from the top or by name alone where nothing is beside the note',
      'journal/Day/Monday.md',
      ['ideas/Plan.md', 'journal/Plan.md', 'Inbox/Trips/Kit.md', 'files/pic.png', 'journal/a.pdf'],
      {
        'ideas/Plan.md': 'ideas/Plan.md',
        'Kit.md': 'Inbox/Trips/Kit.md',
        'Trips/Kit.md': 'Inbox/Trips/Kit.md',
        'files/pic.png': 'files/pic.png',
        'pic.png': 'files/pic.png',
        'a.pdf': 'journal/a.pdf',
      },
    ],
    [
      'the top before a deeper folder that ends the same',
      'Projects/n.md',
      ['Plan.md', 'Archive/Projects/Plan.md'],
      { 'Plan.md': 'Plan.md' },
    ],
    [
      'a relative or absolute one to nothing but what is there',
      'Notes/Day/x.md',
      ['Archive/Plan.md', 'Projects/Plan.md', 'attachments/a.pdf', 'Notes/a.pdf'],
      {
        './Plan.md': null,
        '../Plan.md': null,
        '../Projects/Plan.md': null,
        '../../Projects/Plan.md': 'Projects/Plan.md',
        '/Plan.md': null,
        '../a.pdf': 'Notes/a.pdf',
        './a.pdf': null,
        '/a.pdf': null,
        '../attachments/a.pdf': null,
      },
    ],
  ])('a markdown link: %s', (_what, from, held, links) => {
    const index = space(from, held)
    const found = Object.keys(links).map((target) => [target, reached(index, `[x](${target})`)])
    expect(Object.fromEntries(found)).toEqual(links)
  })
})
describe('a link written to a file', () => {
  const HELD = [
    ...ROADS,
    'c.md',
    'a/b/c.md',
    'b/c.md',
    'X/cover.jpg',
    'X/B/cover.jpg',
    'Board.canvas',
    'X/film.mp4',
    'X/Docs.url',
  ]
  const wikilink = ({ name }: LinkWrite) => `[[${name}]]`
  const markdown = ({ markdown: path }: LinkWrite) => `[x](${path ?? ''})`
  test.each([null, 'Today.md', 'B/x.md', 'X/B/x.md', 'a/new.md', 'b/new.md'])('in %j reaches it', (from) => {
    const index = space(from, HELD)
    for (const path of HELD)
      for (const written of [wikilink, markdown])
        expect(reached(index, noteLinks(index, [path], written).replace(/^!/, '')), path).toBe(path)
  })
  test('is as short as reaches it, one to a line, and a picture is embedded', () => {
    const index = space('B/x.md', HELD)
    const paths = ['b/c.md', 'c.md', 'X/cover.jpg', 'Board.canvas', 'pic.png']
    expect(noteLinks(index, paths, wikilink)).toBe(
      ['[[b/c]]', '[[c]]', '![[cover.jpg]]', '[[Board.canvas]]', '![[/pic.png]]'].join('\n'),
    )
  })
  test('to a note the space has not listed yet is by its name', () => {
    expect(noteLinks(space(null, []), ['Trips/Trips.md'], wikilink)).toBe('[[Trips]]')
  })
})
