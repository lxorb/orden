import { expect, test } from 'vitest'
import { isMarkdownPath } from './api'
import { basename, hiddenUnder, join, normalise, parent, spaceOf, under } from './web-paths'

test.each([
  ['Notes\\a.md', '/Notes/a.md'],
  ['//Notes//', '/Notes'],
  ['', '/'],
  ['/Notes/Work/./2026/../../a.md', '/Notes/a.md'],
  ['/Notes/../../a.md', '/a.md'],
])('%j is the path %j, which never climbs past the root', (written, path) => {
  expect(normalise(written)).toBe(path)
})
test('a path comes apart into its name, its folder and its space, and is joined with one separator', () => {
  expect([basename('/Notes/a.md'), parent('/Notes/deep/a.md'), parent('/Notes')]).toEqual(['a.md', '/Notes/deep', '/'])
  expect([spaceOf('/Notes/deep/a.md'), spaceOf('/')]).toEqual(['/Notes', '/'])
  expect(join('/Notes/', '/a.md')).toBe('/Notes/a.md')
})
test('a folder holds what is below it, not itself nor a sibling its name begins', () => {
  const held = [
    under('/Notes', '/Notes/deep/a.md'),
    under('/', '/a.md'),
    under('/Notes', '/Notes2/a.md'),
    under('/Notes', '/Notes'),
  ]
  expect(held).toEqual([true, true, false, false])
})
test('a file is hidden by a dot below its folder, not by one above', () => {
  expect(['a.md', '.a.md', 'b/.c/a.md'].map((path) => hiddenUnder('/.away/Notes', `/.away/Notes/${path}`))).toEqual(
    ['a.md', '.a.md', 'b/.c/a.md'].map((path) => hiddenUnder('/', `/${path}`)),
  )
  expect(hiddenUnder('/.away/Notes', '/.away/Notes/a.md')).toBe(false)
})
test('every ending the app opens as a note is markdown, and no other', () => {
  const names = ['a.md', 'a.markdown', 'a.mdown', 'a.mkd', 'A.MD', 'a.txt', 'a.md.bak']
  expect(names.filter(isMarkdownPath)).toEqual(names.slice(0, 5))
})
