import { describe, expect, test } from 'vitest'
import {
  draftName,
  endingOf,
  nameFromContent,
  nameFromTitle,
  rowName,
  shownName,
  titleFrom,
} from '@orden/markdown/note-name'
import { type Opener, openerFor } from '../../workspace/src/openers'
import { nameToWrite } from './naming'

const words = 'word '.repeat(40)
describe('a note named after its own words', () => {
  test.each<[string, string | null]>([
    ['\n\n  \n### Real title\n', 'Real title'],
    ['Meeting notes for Tuesday\n', 'Meeting notes for Tuesday'],
    ['- first item\n', 'first item'],
    ['> quoted\n', 'quoted'],
    ['a<b>c|d*e"f: q1/q2\\q3\n', 'a<b>c|d*e"f: q1 q2 q3'],
    ['---\ntags: [a]\n---\nBuy milk\n', 'Buy milk'],
    ['---\n\nB text\n', 'B text'],
    ['- - -\n***\nWords\n', 'Words'],
    ['Set up:\n\n```bash\n# Install dependencies\n```\n', 'Set up:'],
    ['Totals\n\n~~~python\n# compute\n~~~\n\n# Real\n', 'Real'],
    ['intro\r\n# Heading\r\n', 'Heading'],
    ['```npm install``` to set up\n', '```npm install``` to set up'],
    ['Setup\n\n```\n# one\n```js\n# two\n```\n\n# Real\n', 'Real'],
    ['# Notizen über Bücher\n', 'Notizen über Bücher'],
    ['# NUL\n', 'NUL'],
    ['\n\n   \n', null],
    ['# \n', null],
    ['///\n', null],
  ])('%j is %j', (text, name) => {
    expect(nameFromContent(text)).toBe(name)
  })
  test.each<[string, string | null]>([
    ['2026-11-16 Standup', '2026-11-16 Standup'],
    ['a\u0001b', 'a b'],
    ['Lpt1 ', 'Lpt1'],
    ['- - .', null],
    [
      'We should move the weekly planning meeting to Thursday at 9 so everyone can attend.',
      'We should move the weekly planning meeting to Thursday at 9',
    ],
    [`${'a'.repeat(58)}. then more`, 'a'.repeat(58)],
    [`${'a'.repeat(59)}\u{1f600} more`, `${'a'.repeat(59)}\u{1f600}`],
  ])('the title %j is %j', (title, name) => {
    expect(nameFromTitle(title)).toBe(name)
  })
  test('is titled by its first heading near the top, and reads no further', () => {
    expect(titleFrom(['a stray thought', '', '# One', '# Two'])).toBe('One')
    let pulled = 0
    function* endless() {
      for (; pulled < 100_000; pulled++) yield 'prose'
    }
    expect(titleFrom(endless())).toBe('prose')
    expect(pulled).toBeLessThanOrEqual(40)
  })
  test('a draft keeps on screen what a file name would lose, short enough for a tab', () => {
    expect(draftName(['---', 'title: x', '---', '#   Q1:  costs/savings  '])).toBe('Q1: costs/savings')
    expect(draftName(['', ''])).toBeNull()
    expect(draftName([`# ${words}`])?.length).toBeLessThanOrEqual(60)
  })
})
describe('the name a document is listed under', () => {
  test.each<[string, string, string | null]>([
    ['Today.mdown', 'Today', '.mdown'],
    ['Today.MKD', 'Today', '.MKD'],
    ['Board.CANVAS', 'Board', '.CANVAS'],
    ['Page.webloc', 'Page', '.webloc'],
    ['Paper.PDF', 'Paper.PDF', '.PDF'],
    ['Site.html', 'Site.html', '.html'],
    ['shot.png', 'shot.png', '.png'],
    ['shot.png.canvas', 'shot.png', '.canvas'],
    ['backup.md.bak', 'backup.md.bak', '.bak'],
    ['a.canvas.md', 'a.canvas', '.md'],
    ['v1.2 plan.md', 'v1.2 plan', '.md'],
    ['v1.2 plan', 'v1.2 plan', null],
    ['.md', '.md', '.md'],
    ['.url', '.url', '.url'],
    ['.hidden folder', '.hidden folder', null],
  ])('%j is shown as %j with the ending %j, and a rename puts it back', (name, shown, ending) => {
    expect([shownName(name), endingOf(name)]).toEqual([shown, ending])
    expect(nameToWrite(shown, ending ?? '')).toBe(name)
  })
  test('drops the ending of every kind a tab opens but a paper', () => {
    const one: Record<Exclude<Opener, 'pdf' | 'html'>, string> = {
      note: 'Plan.md',
      web: 'Docs.url',
      pages: 'Journal.pages',
      canvas: 'Board.canvas',
      view: 'Bugs.base',
      chat: 'Team.chat',
      term: 'Claude Code.term',
    }
    for (const [kind, name] of Object.entries(one)) {
      expect([openerFor(name, () => false), shownName(name)]).toEqual([kind, name.slice(0, name.lastIndexOf('.'))])
    }
  })
  test('a folder is under its whole name in the file list', () => {
    expect([rowName('Notes.md', true), rowName('Plan.md', false)]).toEqual(['Notes.md', 'Plan'])
  })
})
