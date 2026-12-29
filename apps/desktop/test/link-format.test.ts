import { findLinks } from '@orden/markdown/links'
import { expect, test } from 'vitest'
import { exportOf, rewriteLinks } from '../src/lib/import/src/rewrite'
import { formatLink, LINK_FORMATS, type LinkFormat } from '../src/lib/link-format/src/api'

type Target = Parameters<typeof formatLink>[0]
const DEEP: Target = { name: 'Deep note', path: 'ideas/deep/Deep note.md', from: 'journal/2026/Monday.md' }
const PLAN: Target = { name: 'Plan', path: 'ideas/Plan.md', from: 'journal/Monday.md' }
const HERE: Target = { name: '', path: null, from: 'journal/Monday.md' }

test.each<[string, Target, string, string, string, string]>([
  [
    'a note',
    DEEP,
    '[[Deep note]]',
    '[Deep note](Deep%20note.md)',
    '[Deep note](../../ideas/deep/Deep%20note.md)',
    '[Deep note](ideas/deep/Deep%20note.md)',
  ],
  [
    'a heading',
    { ...PLAN, fragment: 'Next steps' },
    '[[Plan#Next steps]]',
    '[Plan](Plan.md#next-steps)',
    '[Plan](../ideas/Plan.md#next-steps)',
    '[Plan](ideas/Plan.md#next-steps)',
  ],
  [
    'a block, with words of its own',
    { ...PLAN, fragment: '^a1b2c3', shown: 'the plan' },
    '[[Plan#^a1b2c3|the plan]]',
    '[the plan](Plan.md#^a1b2c3)',
    '[the plan](../ideas/Plan.md#^a1b2c3)',
    '[the plan](ideas/Plan.md#^a1b2c3)',
  ],
  ['a heading of this note', { ...HERE, fragment: 'Today' }, '[[#Today]]', ...same('[Today](#today)')],
  ['a heading with marks', { ...HERE, fragment: '_a_ b' }, '[[#_a_ b]]', ...same('[_a_ b](#a-b)')],
  ['a page of a PDF', { name: 'a.pdf', fragment: 'page=3' }, '[[a.pdf#page=3]]', ...same('[a.pdf](a.pdf#page=3)')],
  ['a note whose path is not known', { name: 'Plan' }, '[[Plan]]', ...same('[Plan](Plan.md)')],
])('%s is written as each setting asks', (_, target, ...written) => {
  expect(LINK_FORMATS.map((format) => formatLink(target, format))).toEqual(written)
})
function same(link: string): [string, string, string] {
  return [link, link, link]
}
test.each<[string, Target, string]>([
  ['the folder of a name that needs it to say which', { ...PLAN, name: 'ideas/Plan' }, '[ideas/Plan](ideas/Plan.md)'],
  ['a name said from the top', { name: '/Plan', path: 'Plan.md', from: 'b/n.md' }, '[Plan](/Plan.md)'],
  ['the folder for an alias', { ...PLAN, name: 'Map', file: 'ideas/Plan' }, '[Map](ideas/Plan.md)'],
  ['the path the picker found', { ...PLAN, markdown: '/b/c.md' }, '[Plan](/b/c.md)'],
])('the shortest link keeps %s', (_, target, written) => {
  expect(formatLink(target, 'shortest')).toBe(written)
})
test('a link is read back as one link to the note it was written for, whatever its name, heading or words hold', () => {
  const names = ['C# basics', 'a[b]', 'a]b', 'a[b', 'a (1)', 'a|b', 'it`s', 'a%20b', 'x = 1', 'a^b']
  for (const format of LINK_FORMATS) {
    for (const name of names) {
      const [named, ...more] = findLinks(`${formatLink({ name, path: `${name}.md` }, format)} and \`x\``)
      expect(more, `${format} ${name}`).toEqual([])
      expect(named?.target.replace(/\.md$/, ''), `${format} ${name}`).toBe(name)
    }
    for (const words of [...names, 'e\\'])
      for (const held of [{ shown: words }, { fragment: words }]) {
        const [link, ...rest] = findLinks(`${formatLink({ ...PLAN, ...held }, format)} and \`x\``)
        expect(rest, `${format} ${JSON.stringify(held)}`).toEqual([])
        expect(link?.target, `${format} ${JSON.stringify(held)}`).toMatch(/Plan(?:\.md)?$/)
      }
  }
})
test('an embed stays one where a wikilink cannot name the note', () => {
  expect(formatLink({ ...PLAN, embed: true }, 'wikilink')).toBe('![[Plan]]')
  expect(formatLink({ name: 'C# basics', embed: true }, 'wikilink')).toBe('![C# basics](C%23%20basics.md)')
})
test('an import writes links in the form it is given, a wikilink unless told otherwise', () => {
  const imported = (links?: LinkFormat) =>
    rewriteLinks(
      '[the plan](old/Plan.md) [[old/Plan]]',
      { was: 'old/Monday.md', now: 'journal/Monday.md' },
      exportOf([{ source: { path: 'old/Plan.md' }, to: 'ideas/Plan.md' }], 'obsidian', links),
    )
  expect(imported()).toBe('[[Plan|the plan]] [[ideas/Plan]]')
  expect(imported('relative')).toBe('[the plan](../ideas/Plan.md) [Plan](../ideas/Plan.md)')
})
