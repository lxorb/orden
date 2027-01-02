import { beforeEach, describe, expect, test } from 'vitest'
import { Text } from '@orden/editor'
import { placeIn, Places } from './positions'

const textOf = (words: string) => Text.of(words.split('\n'))
const NOTE = '# A\n\none\n\n# B\n\nsame\n\nsame\n\nlast words'
const SEEN = { doc: textOf(NOTE), caret: NOTE.indexOf('words'), top: { line: 7, lift: 3 }, folds: [0, 4] }
const open = (locked: readonly string[] = []) => new Places((name) => locked.includes(name))
const lineAt = (words: string, caret: number) => textOf(words).lineAt(caret).text
beforeEach(() => localStorage.clear())
describe('the place of a note', () => {
  test('is found again by the words it was at, whatever came above', () => {
    open().keep([{ name: '/a.md', seat: 's', place: SEEN }])
    const now = `# New\n\nmore\n\n${NOTE}`
    const place = open().of('/a.md', textOf(now))!
    expect(now.slice(place.caret)).toBe('words')
    expect(place).toMatchObject({ top: { line: 11, lift: 3 }, folds: [4, 8] })
    expect(localStorage.getItem('orden:places')).not.toMatch(/words|last|same/)
  })
  test.each([
    ['one more line like it', NOTE.replace('same', 'same\n\nsame'), [0, 4]],
    ['its words changed', NOTE.replace('# B', '# C'), [0, 8]],
    ['its words gone', NOTE.replace('# A\n\n', ''), [2, 6]],
  ])('keeps no fold it is not sure of: %s', (_, now, folds) => {
    expect(placeIn({ ...SEEN, folds: [0, 4, 8] }, textOf(now)).folds).toEqual(folds)
  })
  test('is in the line of today where its words are gone, and never past the end', () => {
    const [shorter, same] = ['# A\n\ntwo', NOTE.replace('last words', 'end\n\nmore')]
    expect(placeIn(SEEN, textOf(shorter)).caret).toBe(shorter.length)
    expect(lineAt(same, placeIn(SEEN, textOf(same)).caret)).toBe('end')
  })
  test('is its own for each view, and a new view takes the last one', () => {
    const places = open()
    places.keep([{ name: '/a.md', seat: 'left', place: SEEN }])
    places.keep([{ name: '/a.md', seat: 'right', place: { ...SEEN, caret: 1 } }])
    const caret = (seat?: string) => open().of('/a.md', SEEN.doc, seat)?.caret
    expect([caret('left'), caret('right'), caret('new')]).toEqual([SEEN.caret, 1, 1])
  })
  test('goes where the note goes, and only there', () => {
    const places = open()
    for (const name of ['/Work/a.md', '/Workshop.md']) places.keep([{ name, seat: 's', place: { ...SEEN } }])
    places.follow({ op: 'moved', from: '/Work', to: '/Play', kind: 'folder', root: '/' })
    const known = ['/Play/a.md', '/Work/a.md', '/Workshop.md'].map((name) => !!places.of(name, SEEN.doc))
    expect(known).toEqual([true, false, true])
  })
  test('is kept for the last 300 notes', () => {
    const places = open()
    places.keep(Array.from({ length: 340 }, (_, at) => ({ name: `/${String(at)}.md`, seat: 's', place: { ...SEEN } })))
    expect(['/0.md', '/39.md', '/40.md', '/339.md'].map((name) => !!places.of(name, SEEN.doc))).toEqual([
      false,
      false,
      true,
      true,
    ])
  })
})
test('nothing of a locked note is stored, and what was stored goes when it is locked', () => {
  const locked: string[] = []
  const places = open(locked)
  places.keep([{ name: '/a.md', seat: 's', place: SEEN }])
  places.toggleOutline('/a.md', 'key')
  expect(localStorage.getItem('orden:places')).toContain('/a.md')
  locked.push('/a.md')
  places.write()
  expect(localStorage.getItem('orden:places')).toBe('{}')
  expect([places.of('/a.md', SEEN.doc)?.caret, [...places.outline('/a.md')]]).toEqual([SEEN.caret, ['key']])
  expect(open().of('/a.md', SEEN.doc)).toBeUndefined()
})
