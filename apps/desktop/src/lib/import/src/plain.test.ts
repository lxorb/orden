import { describe, expect, test } from 'vitest'
import { counts } from './plan'
import { readAs } from './read'
import { readPlain } from './plain'
import { sourceOf } from './sources'
import { file, noteAt } from './fixtures'

describe('a folder of markdown', () => {
  test('keeps its folders, its notes and its pictures', async () => {
    const plan = await readPlain([
      file('Plans/Trip.md', '# Trip\n\nSee [the list](../Lists/Kit.md).\n'),
      file('Lists/Kit.md', '# Kit\n\n![](../Pictures/tent.png)\n'),
      file('Pictures/tent.png', 'PNG'),
    ])
    expect(counts(plan)).toEqual({ notes: 2, files: 1, folders: 3 })
    expect(plan.files.map((one) => one.path)).toEqual(['Plans/Trip.md', 'Lists/Kit.md', 'Pictures/tent.png'])
  })
  test('a link to another note becomes a wikilink, however it was written', async () => {
    const plan = await readPlain([
      file('A.md', 'One [the kit](Lists/Kit.md), two [[Kit]], three [k](Lists%2FKit.md).'),
      file('Lists/Kit.md', '# Kit'),
    ])
    const text = noteAt(plan, 'A.md')
    expect(text).toContain('[[Kit|the kit]]')
    expect(text).toContain('two [[Kit]]')
    expect(text).toContain('three [[Kit|k]]')
  })
  test('a link to a picture stays a link, with a path that resolves', async () => {
    const plan = await readPlain([
      file('Plans/Trip.md', '![tent](../Pictures/a tent.png)'),
      file('Pictures/a tent.png', 'PNG'),
    ])
    expect(noteAt(plan, 'Plans/Trip.md')).toContain('![tent](../Pictures/a%20tent.png)')
  })
  test('a link to somewhere else entirely is left alone', async () => {
    const plan = await readPlain([
      file('A.md', '[web](https://example.com/a.md) [down](#heading) [mail](mailto:a@b.c)'),
    ])
    const text = noteAt(plan, 'A.md')
    expect(text).toContain('[web](https://example.com/a.md)')
    expect(text).toContain('[down](#heading)')
    expect(text).toContain('[mail](mailto:a@b.c)')
  })
  test('a link to a note that was not exported is left as it was', async () => {
    const plan = await readPlain([file('A.md', '[gone](Somewhere/Else.md)')])
    expect(noteAt(plan, 'A.md')).toContain('[gone](Somewhere/Else.md)')
  })
  test('leaves out what the two desktops leave in every folder', async () => {
    const plan = await readAs('markdown', [
      file('A.md', '# A'),
      file('.DS_Store', 'junk'),
      file('__MACOSX/._A.md', 'junk'),
      file('Notes/Thumbs.db', 'junk'),
      file('Icon\r', ''),
      file('Notes/Icon\r', ''),
    ])
    expect(plan.files).toHaveLength(1)
  })
  test('a name a disk on Windows could not hold is kept, folders too', async () => {
    const plan = await readPlain([file('Plans: 2026/What? Why.md', '# x')])
    expect(plan.files[0]?.path).toBe('Plans: 2026/What? Why.md')
  })
  test('two notes that differ only in a character a disk minds stay two names', async () => {
    const plan = await readPlain([file('A: b.md', '# one'), file('A? b.md', '# two')])
    expect(plan.files.map((one) => one.path)).toEqual(['A: b.md', 'A? b.md'])
  })
  test("a note saved in Windows' own code page arrives with its accents", async () => {
    const bytes = Uint8Array.of(0x43, 0x61, 0x66, 0xe9)
    const plan = await readPlain([sourceOf('Old.txt', bytes)])
    expect(noteAt(plan, 'Old.md')).toBe('Café\n')
  })
  test('and one saved as UTF-16 does too', async () => {
    const said = 'Köln'
    const bytes = new Uint8Array(2 + said.length * 2)
    bytes.set([0xff, 0xfe])
    for (let at = 0; at < said.length; at += 1) bytes[2 + at * 2] = said.charCodeAt(at)
    const plan = await readPlain([sourceOf('Unicode.txt', bytes)])
    expect(noteAt(plan, 'Unicode.md')).toBe('Köln\n')
  })
  test('a text file is a note', async () => {
    const plan = await readPlain([file('Note.txt', 'Just words')])
    expect(plan.files[0]?.path).toBe('Note.md')
  })
  test("and a text file's words read back as themselves, not as markdown", async () => {
    const plan = await readPlain([file('Note.txt', 'Costs $5-$10\nFine <img src=x onerror=alert(1)>\nTitle\n---\n')])
    const text = noteAt(plan, 'Note.md')
    expect(text).toContain('\\$5-\\$10')
    expect(text).not.toMatch(/(?<!\\)<img/)
    expect(text).not.toMatch(/^---$/m)
  })
  test('but a text file written in markdown keeps its markdown', async () => {
    const draft = '# Chapter one\n\nIt was *quiet*. See [notes](Notes.txt) and [[Notes]].\n\n> A quote\n'
    const plan = await readPlain([file('Draft.txt', draft)])
    expect(noteAt(plan, 'Draft.md')).toBe(draft)
  })
  test.each([
    ['a checklist', 'Groceries\n\n- [ ] milk\n- [x] eggs\n'],
    ['a nested task', 'Todo\n  * [X] call #work\n'],
    ['struck words', 'Plans\n\nGo ~~Monday~~ Tuesday.\n'],
    ['words in underscores', 'It was _quiet_.\n'],
    ['an empty task', 'Todo\n- [ ]\n'],
    ['numbered tasks', 'Todo\n1. [ ] milk\n2) [x] eggs\n'],
    ['a quoted task', '> - [ ] milk\n'],
    ['underscores in quotes', 'It was "_quiet_", (_calm_) and _well_-kept.\n'],
    ['a block of code', '~~~\ncosts $5\n~~~\n'],
    ['a strike in brackets', 'Go (~~Monday~~) Tuesday.\n'],
  ])('and so does a text file with only %s for markdown', async (_, draft) => {
    const plan = await readPlain([file('Draft.txt', draft)], { format: 'markdown' })
    expect(noteAt(plan, 'Draft.md')).toBe(draft)
  })
  test.each([
    ['snake case', 'Open file_name_here.txt for $5.\n'],
    ['a tilde', 'About ~5 min for $5, or ~~ 10.\n'],
    ['brackets', '- [a] first for $5\n- [ ]missing space\n'],
    ['tildes inside words', 'a~~b~~c, ~~5~~10 for $5\n'],
    ['a cheer', 'Done for $5 _o_ yay\n'],
    ['snake case in quotes', 'Open "_init_x" or (some_var_) for $5\n'],
  ])('while one with only %s is still plain text', async (_, words) => {
    const plan = await readPlain([file('Note.txt', words)])
    expect(noteAt(plan, 'Note.md')).toContain('\\$5')
  })
  test('and an export that only ever writes plain text has its words escaped', async () => {
    const plan = await readPlain([file('Note.txt', '# not a heading\n\n*stars*\n')], {
      format: 'apple-notes',
    })
    expect(noteAt(plan, 'Note.md')).toBe('\\# not a heading\n\n\\*stars\\*\n')
  })
  test('while a markdown file keeps its markdown', async () => {
    const plan = await readPlain([file('Note.md', 'Costs $x$\n\n<u>under</u>\n')])
    expect(noteAt(plan, 'Note.md')).toBe('Costs $x$\n\n<u>under</u>\n')
  })
})
test('a link in a folder of markdown opens the note it would open in the app, whatever the case of a namesake', async () => {
  const plan = await readPlain([file('Home.md', '[[plan]]\n'), file('Plan.md', 'near'), file('Work/plan.md', 'far')])
  expect(noteAt(plan, 'Home.md')).toBe('[[plan]]\n')
})
test('the cover of a note names its picture where that landed', async () => {
  const plan = await readPlain([
    file('Trip.md', '---\ncover: my%20%20pics/a.png\n---\nx\n'),
    file('my  pics/a.png', 'PNG'),
  ])
  expect(noteAt(plan, 'Trip.md')).toContain('cover: my%20pics/a.png\n')
})
test('a TextBundle becomes the note it holds, named after the bundle, with its assets', async () => {
  const plan = await readPlain([
    file('Trips/Iceland.textbundle/info.json', '{"version":2}'),
    file('Trips/Iceland.textbundle/text.md', '# Iceland\n\n![](assets/shot.png) [x](To%20%20do.md)\n'),
    file('Trips/Iceland.textbundle/assets/shot.png', 'PNG'),
    file('Trips/To  do.textbundle/text.md', 'Go'),
  ])
  expect(plan.files.map((one) => one.path)).toEqual(['Trips/Iceland.md', 'assets/shot.png', 'Trips/To do.md'])
  expect(noteAt(plan, 'Trips/Iceland.md')).toContain('![](../assets/shot.png) [[To do|x]]')
})
test('a link out of a TextBundle opens the file its path leads to, not a namesake one folder up', async () => {
  const plan = await readPlain([
    file('Trips/Ice.textbundle/info.json', '{"version":2}'),
    file('Trips/Ice.textbundle/text.md', '[x](../To%20do.md) ![y](../a.png)\n'),
    file('Trips/To do.md', 'near'),
    file('To do.md', 'far'),
    file('Trips/a.png', 'near'),
    file('a.png', 'far'),
  ])
  expect(noteAt(plan, 'Trips/Ice.md')).toBe('[[To do|x]] ![y](a.png)\n')
})
describe('a folder of HTML', () => {
  test('becomes markdown, and says that it was HTML', async () => {
    const plan = await readPlain(
      [file('Page.html', '<h1>Page</h1><p>One <b>bold</b> word and a <ul><li>list</li></ul></p>')],
      { format: 'onenote' },
    )
    const text = noteAt(plan, 'Page.md')
    expect(text).toContain('# Page')
    expect(text).toContain('**bold**')
    expect(text).toContain('- list')
    expect(plan.lost[0]).toBe('1 pages came as HTML, so their words are kept and their look is not')
  })
  test('a link between two pages of an HTML export still finds its note', async () => {
    const plan = await readPlain([file('A.html', '<a href="B.html">to B</a>'), file('B.html', '<h1>B</h1>')])
    expect(noteAt(plan, 'A.md')).toContain('[[B|to B]]')
  })
  test('a video in a page is a link to the file that arrived beside it', async () => {
    const plan = await readPlain([
      file('Page.html', '<h1>Page</h1><video src="media/clip.mp4" controls></video>'),
      file('media/clip.mp4', 'MP4'),
    ])
    expect(noteAt(plan, 'Page.md')).toContain('[clip.mp4](media/clip.mp4)')
  })
})
