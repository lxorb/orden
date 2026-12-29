import { diskName } from '@orden/markdown/disk-names'
import { describe, expect, test } from 'vitest'
import { hasNotionId, keptName, Names, safeName, safeParts, titleFrom, withoutNotionId } from './names'

describe('a title as a file name', () => {
  test('keeps every character a title holds but a separator, since a space keeps notes by name', () => {
    expect(safeName('Plans: 2026')).toBe('Plans: 2026')
    expect(safeName('9/11 notes')).toBe('9 11 notes')
    expect(safeName('a\\b')).toBe('a b')
    expect(safeName('What? Why!')).toBe('What? Why!')
    expect(safeName('<Draft> "one" | *two*')).toBe('<Draft> "one" | *two*')
  })
  test('keeps a dot at the end, and loses a space there', () => {
    expect(safeName('Plans.')).toBe('Plans.')
    expect(safeName('Plans ')).toBe('Plans')
  })
  test('loses a dot at the start, which hides a file from every list and from sync', () => {
    expect(safeName('.NET plan')).toBe('_NET plan')
    expect(safeName('.Archive')).toBe('_Archive')
    expect(safeName('NET plan')).toBe('NET plan')
    expect(safeName('...')).toBe('Untitled')
    expect(safeName('Node.js notes')).toBe('Node.js notes')
  })
  test('a title of nothing gets a name', () => {
    expect(safeName('')).toBe('Untitled')
    expect(safeName('///')).toBe('Untitled')
  })
  test('keeps the names MS-DOS took, which only a disk minds', () => {
    expect(safeName('con')).toBe('con')
    expect(safeName('LPT1')).toBe('LPT1')
    expect(safeName('Con. Law')).toBe('Con. Law')
    expect(keptName('aux.config')).toBe('aux.config')
  })
  test('kept from disk keeps a dot or a space before its extension', () => {
    expect(keptName('Wait for it...', '.md')).toBe('Wait for it...')
    expect(keptName('Draft ', '.md')).toBe('Draft ')
    expect(keptName('Why?', '.md')).toBe('Why?')
  })
  test('kept from disk turns the look-alikes Orden wrote for a disk back into what they stand for', () => {
    expect(safeParts('Q1： costs/What？ Now.md')).toBe('Q1: costs/What? Now.md')
    expect(safeParts('Drafts．/ＣON.md', undefined, keptName)).toBe('Drafts./CON.md')
    expect(keptName('"Ship it"', '.md')).toBe('"Ship it"')
    expect(keptName(' Inbox', '.md')).toBe(' Inbox')
  })
  test('is short enough to leave room for the folders above it', () => {
    expect(safeName('a'.repeat(300))).toHaveLength(96)
  })
  test('and never cuts a character in half', () => {
    expect(safeName(`${'a'.repeat(95)}😀😀`)).toBe(`${'a'.repeat(95)}😀`)
    expect(titleFrom(`${'a'.repeat(95)}😀😀`)).toBe(`${'a'.repeat(95)}😀`)
  })
  test('fits the 255 bytes a disk has for it with its ending', () => {
    for (const title of ['漢'.repeat(120), '😀'.repeat(120), '?'.repeat(120), `${'漢'.repeat(83)} 漢`]) {
      const name = safeName(title)
      const bytes = new TextEncoder().encode(diskName(`${name}.md`)).length
      expect([name, bytes > 245 && bytes <= 255]).toEqual([name.trim(), true])
      expect(safeParts(`${title}.md`)).toBe(`${name}.md`)
    }
  })
  test('a newline in a title is a space', () => {
    expect(safeName('One\nTwo')).toBe('One Two')
  })
})
describe('the id Notion sticks on every name', () => {
  test('comes off, extension and all', () => {
    expect(withoutNotionId('Plan 1a2b3c4d5e6f78901a2b3c4d5e6f7890.md')).toBe('Plan.md')
    expect(withoutNotionId('Plan-1a2b3c4d5e6f78901a2b3c4d5e6f7890')).toBe('Plan')
  })
  test('comes off a folder with a dot in its name, which is no extension', () => {
    expect(withoutNotionId('v1.2 Plans 1a2b3c4d5e6f78901a2b3c4d5e6f7890')).toBe('v1.2 Plans')
    expect(withoutNotionId('v1.2 Plans 1a2b3c4d5e6f78901a2b3c4d5e6f7890.md')).toBe('v1.2 Plans.md')
  })
  test("is recognised, which is how a zip is known to be Notion's", () => {
    expect(hasNotionId('Plan 1a2b3c4d5e6f78901a2b3c4d5e6f7890.md')).toBe(true)
    expect(hasNotionId('Plan.md')).toBe(false)
    expect(hasNotionId('Plan 1a2b3c4d5e6f7890.md')).toBe(false)
  })
})
describe('a title out of the words', () => {
  test('is the heading when there is one', () => {
    expect(titleFrom('# The plan\n\nWords')).toBe('The plan')
    expect(titleFrom('\n\n### Deeper\n')).toBe('Deeper')
  })
  test('is the first line when there is not', () => {
    expect(titleFrom('Some words\nmore')).toBe('Some words')
  })
  test('is nothing for nothing', () => {
    expect(titleFrom('   \n\n')).toBeNull()
  })
})
describe("keeping an import's own names apart", () => {
  test('steps the second one the way the app steps a new note', () => {
    const names = new Names()
    expect(names.free('Note.md')).toBe('Note.md')
    expect(names.free('Note.md')).toBe('Note 2.md')
    expect(names.free('Note.md')).toBe('Note 3.md')
  })
  test('counts two names that differ only in case as the same name', () => {
    const names = new Names()
    names.free('note.md')
    expect(names.free('Note.md')).toBe('Note 2.md')
  })
  test('a folder can be held without asking for a name', () => {
    const names = new Names()
    names.hold('Plans')
    expect(names.has('plans')).toBe(true)
    expect(names.free('Plans')).toBe('Plans 2')
  })
  test('a name with no extension steps at the end', () => {
    const names = new Names()
    names.free('Folder')
    expect(names.free('Folder')).toBe('Folder 2')
  })
  test('a folder with a dot in its name keeps it', () => {
    const names = new Names()
    names.free('v1.2/Note')
    expect(names.free('v1.2/Note')).toBe('v1.2/Note 2')
  })
})
