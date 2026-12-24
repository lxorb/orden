import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { diskName, ordenName } from '@orden/markdown/disk-names'
import { expect, test } from 'vitest'
import { extensionOf, nameFault, nameToCommit, nameToWrite } from './naming'

test.each<[string | null, string, string, string[]]>([
  ['empty', '   ', '.md', []],
  ['separator', 'Work/Plan', '.md', []],
  ['separator', 'Work\\Plan', '.md', []],
  ['control', 'Pl\tan', '.md', []],
  ['dots', '..', '.md', []],
  ['long', 'a'.repeat(201), '.md', []],
  [null, 'Plan ', '.md', []],
  [null, 'What? a<b|c"d*: CON.', '.md', []],
  ['taken', 'plan', '.md', ['Plan.md', 'Work']],
  ['taken', 'Übersicht', '.md', ['U\u0308bersicht.md']],
  [null, 'Work', '.md', ['Plan.md', 'Work']],
  [null, 'Plan', '', ['Plan.md', 'Work']],
  ['taken', 'lecture.pages.pdf', '.pdf', ['Lecture.pages']],
  ['taken', 'Report', '.pages', ['Report.pages.pdf']],
  [null, 'Lecture', '.pdf', ['Lecture.pages']],
  [null, 'Report', '.md', ['Report.pages.pdf']],
])('the fault is %j for %j%s among %j', (fault, typed, extension, taken) => {
  expect(nameFault({ typed, extension, taken })).toBe(fault)
})
test.each<[string, string, string]>([
  ['Plan ', '.md', 'Plan.md'],
  ['Archive', '', 'Archive'],
  ['paper.PDF', '.pdf', 'paper.pdf'],
  ['NOTE.md', '.MD', 'NOTE.MD'],
])('%j with the ending %j is written as %j', (typed, extension, written) => {
  expect(nameToWrite(typed, extension)).toBe(written)
})
test('a folder has no ending to keep, a file keeps its own, and a name with none is a note', () => {
  expect([
    extensionOf('v1.2 Work', true),
    extensionOf('Plan.markdown', false),
    extensionOf('v1.2 plan', false),
  ]).toEqual(['', '.markdown', '.md'])
})
test.each<[string | null, string, { was: string; current?: string; extension: string }]>([
  ['Second quarter.md', 'Second quarter', { was: 'Plan', extension: '.md' }],
  [null, 'Work/Plan', { was: 'Plan', extension: '.md' }],
  [null, 'Taken', { was: 'Plan', extension: '.md' }],
  [null, '  Plan  ', { was: 'Plan', extension: '.md' }],
  [null, '', { was: '', extension: '.md' }],
  ['Fresh.md', 'Fresh', { was: '', extension: '.md' }],
  ['Blog.url', 'Blog', { was: 'Blog.url', current: 'Blog.url.url', extension: '.url' }],
  [null, ' Blog.url ', { was: 'Blog.url', current: 'Blog.url.url', extension: '.url' }],
  [null, 'Blog.URL', { was: 'Blog', current: 'Blog.url', extension: '.url' }],
])('a rename writes %j when %j is typed over %j', (written, typed, row) => {
  expect(nameToCommit({ ...row, typed, taken: ['Taken.md'] })).toBe(written)
})
test('the names the crate keeps for devices are names a space takes, turned on the way to a disk', () => {
  const paths = readFileSync(
    fileURLToPath(new URL('../../../../src-tauri/crates/base/src/paths.rs', import.meta.url)),
    'utf8',
  )
  const [, count, list = ''] = /pub const RESERVED: \[&str; (\d+)\] = \[([^\]]*)\]/.exec(paths) ?? []
  const crate = [...list.matchAll(/"([^"]+)"/g)].map((one) => one[1] ?? '')
  expect(crate).toHaveLength(Number(count))
  expect(crate).toEqual(expect.arrayContaining(['CON', 'NUL', 'CONIN$', 'CONOUT$', 'COM0', 'COM9', 'COM³', 'LPT¹']))
  for (const name of crate) {
    expect(nameFault({ typed: name, extension: '.md', taken: [] }), name).toBeNull()
    expect(diskName(`${name}.md`), name).not.toBe(`${name}.md`)
    expect(ordenName(diskName(`${name}.md`)), name).toBe(`${name}.md`)
  }
})
