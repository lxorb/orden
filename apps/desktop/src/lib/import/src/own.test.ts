import { describe, expect, test } from 'vitest'
import { file, noteAt } from './fixtures'
import type { FormatId } from './plan'
import { readAs } from './read'

const FORMATS: FormatId[] = ['obsidian', 'markdown', 'bear', 'craft', 'logseq', 'onenote', 'apple-notes', 'notion']
const settings = file('.obsidian/app.json', '{"useMarkdownLinks":true}')
const paths = async (format: FormatId, ...sources: ReturnType<typeof file>[]) =>
  (await readAs(format, [settings, ...sources])).files.map((one) => one.path).sort()

describe('a folder brought in', () => {
  test.each(FORMATS)('as %s leaves what apps and systems keep for themselves', async (format) => {
    const found = await paths(
      format,
      file('A.md', '[[Old]] [gone](.trash/Old.md) [css](.obsidian/snippets/wide.css)'),
      file('.obsidian/snippets/wide.css', 'body {}'),
      file('.trash/Old.md', '# Old'),
      file('.git/HEAD', 'ref'),
      file('.DS_Store', 'junk'),
      file('Thumbs.db', 'junk'),
      file('desktop.ini', 'junk'),
      file('node_modules/x/README.md', '# x'),
    )
    expect(found).toEqual(['A.md'])
  })
  test.each(FORMATS)('as %s keeps a note whose title starts with a dot, where it can be seen', async (format) => {
    expect(await paths(format, file('A.md', 'a'), file('.NET tips.md', 'Use LINQ'))).toEqual(['A.md', '_NET tips.md'])
  })
  test.each(['obsidian', 'markdown'] as const)(
    'as %s keeps what its notes link in a hidden folder, and the links follow',
    async (format) => {
      const plan = await readAs(format, [
        file('.obsidian/app.json', '{}'),
        file(
          'Wiki/Home.md',
          '![](/.attachments/my%20cat.png)\n\n![[.attachments/dog.png]]\n\n[map](../.attachments/map.pdf) [[.private/Index]]',
        ),
        file('.attachments/my cat.png', 'PNG'),
        file('.attachments/dog.png', 'PNG'),
        file('.attachments/map.pdf', '%PDF'),
        file('.attachments/unused.png', 'PNG'),
        file('.private/Index.md', '[next](Next.md)'),
        file('.private/Next.md', 'x'),
        file('.history/Home.md', 'an old copy'),
      ])
      expect(plan.files.map((one) => one.path).sort()).toEqual([
        'Wiki/Home.md',
        '_attachments/dog.png',
        '_attachments/map.pdf',
        '_attachments/my cat.png',
        '_private/Index.md',
        '_private/Next.md',
      ])
      const home = noteAt(plan, 'Wiki/Home.md')
      expect(home).toContain('![](../_attachments/my%20cat.png)')
      expect(home).toContain('[map](../_attachments/map.pdf)')
      expect(home).not.toContain('[.')
    },
  )
})
