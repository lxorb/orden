import { describe, expect, test } from 'vitest'
import { tagChange, tagChanges } from './tag-edits'

const NOTE = `---
tags: [work/orden, other]
---

# Notes

A line about #work/orden and one about #work/orden/canvas.
Nothing here about #working.
`
const change = (from: string, to: string | null, body = NOTE) => tagChange('/space/a.md', body, from, to)
describe('renaming a tag in one note', () => {
  test('rewrites the node and leaves what hung off it', () => {
    const made = change('work/orden', 'work/core')
    expect(made?.after).toContain('tags: [work/core, other]')
    expect(made?.after).toContain('about #work/core and one about #work/core/canvas')
  })
  test('keeps the case of the parents it did not rename', () => {
    const body = '---\ntags: [ProjectX/Notes, Reading]\n---\n\n#ProjectX/Notes and #ProjectX/Plans\n'
    expect(change('projectx/notes', 'projectx/docs', body)?.after).toBe(
      '---\ntags: [ProjectX/docs, Reading]\n---\n\n#ProjectX/docs and #ProjectX/Plans\n',
    )
    expect(change('projectx/notes', 'projectx', body)?.after).toContain('#ProjectX and')
  })
  test('to a place under itself, once', () => {
    expect(change('work', 'work/orden', '#Work and #work/plan\n')?.after).toBe('#Work/orden and #work/orden/plan\n')
  })
  test('and leaves a tag that only starts the same way', () => {
    expect(change('work/orden', 'work/core')?.after).toContain('#working')
  })
  test('reaching a whole subtree from its root', () => {
    const made = change('work', 'jobs')
    expect(made?.after).toContain('tags: [jobs/orden, other]')
    expect(made?.after).toContain('#jobs/orden/canvas')
  })
  test('as edits the size of the words that changed, not of the note', () => {
    const made = change('work/orden', 'work/core')
    expect(made?.edits).toHaveLength(3)
    for (const edit of made?.edits ?? []) expect(edit.insert).toBe('work/core')
  })
  test('with the way back, so undoing it moves no caret', () => {
    const made = change('work/orden', 'work/core')!
    let out = ''
    let at = 0
    for (const edit of made.back) {
      out += made.after.slice(at, edit.from) + edit.insert
      at = edit.to
    }
    expect(out + made.after.slice(at)).toBe(NOTE)
  })
  test('and nothing at all for a note that never said it', () => {
    expect(change('absent', 'present')).toBeNull()
    expect(change('work/orden', 'work/core', '# Just a heading\n')).toBeNull()
  })
})
describe('taking a tag away', () => {
  test('takes the hash and the space with it', () => {
    const made = change('work/orden', null)
    expect(made?.after).toContain('A line about and one about.')
  })
  test('and the list entry it was, leaving the others', () => {
    expect(change('work/orden', null)?.after).toContain('tags: [other]')
  })
  test('and everything under the node', () => {
    const made = change('work/orden', null)
    expect(made?.after).not.toContain('#work/orden')
    expect(made?.after).toContain('#working')
  })
  test('with the way back, which puts every one of them back', () => {
    const made = change('work/orden', null)!
    let out = ''
    let at = 0
    for (const edit of made.back) {
      out += made.after.slice(at, edit.from) + edit.insert
      at = edit.to
    }
    expect(out + made.after.slice(at)).toBe(NOTE)
  })
})
describe('across a space', () => {
  const notes: Record<string, string> = {
    '/space/a.md': 'about #work/orden\n',
    '/space/b.md': 'about #other\n',
    '/space/c.md': '---\ntags:\n  - work/orden/canvas\n---\n\nwords\n',
  }
  test('only the notes that said it are changed', async () => {
    const made = await tagChanges(Object.keys(notes), 'work/orden', 'work/core', (path) =>
      Promise.resolve(notes[path] ?? null),
    )
    expect(made.map((one) => one.path)).toEqual(['/space/a.md', '/space/c.md'])
    expect(made[0]?.after).toBe('about #work/core\n')
    expect(made[1]?.after).toContain('- work/core/canvas')
  })
  test('and none at all when one of them cannot be read', async () => {
    const paths = [...Object.keys(notes), '/space/away.md']
    const textOf = (path: string) => Promise.resolve(notes[path] ?? null)
    await expect(tagChanges(paths, 'work/orden', 'work/core', textOf)).rejects.toThrow()
  })
})
describe('in a note written with CRLF endings', () => {
  const crlf = (text: string) => text.replace(/\n/g, '\r\n')
  test('a rename reaches the front matter and keeps the endings', () => {
    const made = change('work', 'job', crlf('---\ntags: [work, other]\n---\n\nx #work\n'))
    expect(made?.after).toBe(crlf('---\ntags: [job, other]\n---\n\nx #job\n'))
  })
  test('taking a tag away cuts it from the list on the key', () => {
    const made = change('work', null, crlf('---\ntags: [work, other]\n---\nx\n'))
    expect(made?.after).toBe(crlf('---\ntags: [other]\n---\nx\n'))
  })
  test('and an item that held nothing else goes with its whole line', () => {
    const made = change('work', null, crlf('---\ntags:\n  - work\n  - other\n---\nx\n'))
    expect(made?.after).toBe(crlf('---\ntags:\n  - other\n---\nx\n'))
  })
})
describe('next to a link to a heading', () => {
  const note = '## Setup\n\nSee [setup](#setup). Tagged #setup and **#setup**.\n'
  test('a rename leaves the link and reaches the tag in bold', () => {
    expect(change('setup', 'install', note)?.after).toBe(
      '## Setup\n\nSee [setup](#setup). Tagged #install and **#install**.\n',
    )
  })
  test('and so does taking the tag away', () => {
    const after = change('setup', null, note)?.after ?? ''
    expect(after).toContain('See [setup](#setup). Tagged and')
    expect(after.match(/#setup/g)).toHaveLength(1)
  })
})
describe('next to an address and inside marks', () => {
  test('a rename leaves a link that only names the tag in its query', () => {
    const note = 'see [docs](https://x.test/app?tab=#setup) #setup\n'
    expect(change('setup', 'install', note)?.after).toBe('see [docs](https://x.test/app?tab=#setup) #install\n')
  })
  test('a rename keeps the marks round a tag, underscores included', () => {
    expect(change('urgent', 'later', '_#urgent_ call\n')?.after).toBe('_#later_ call\n')
  })
  test('taking a tag away takes the marks it was the whole of', () => {
    expect(change('todo', null, 'Shipped\n~~#todo~~\nMore #a\n')?.after).toBe('Shipped\n\nMore #a\n')
    expect(change('todo', null, 'Done ==#todo== and **#todo** now\n')?.after).toBe('Done and now\n')
  })
})
describe('two tags taken away side by side', () => {
  test('both go, wherever they stand', () => {
    expect(change('work', null, '#work #work/sub\n')?.after).toBe('\n')
    expect(change('todo', null, '#todo #todo\n')?.after).toBe('\n')
    expect(change('work', null, '**#work**, #work\n')?.after).toBe('\n')
    expect(change('work', null, '---\ntags: [work, work/sub]\n---\n')?.after).toBe('---\ntags: []\n---\n')
    expect(change('work', null, '---\ntags: work, work/sub\n---\n')?.after).toBe('---\ntags: \n---\n')
  })
  test('a comma right before another mark stays, so that mark makes no new tag', () => {
    expect(change('home', null, '#home,#plan\n')?.after).toBe(',#plan\n')
    expect(change('work', null, '#work,#work/sub\n')?.after).toBe(',#work/sub\n')
  })
  test('a space before the comma that follows goes with the tag', () => {
    expect(change('work', null, '---\ntags: [work , home]\n---\n')?.after).toBe('---\ntags: [home]\n---\n')
  })
})
