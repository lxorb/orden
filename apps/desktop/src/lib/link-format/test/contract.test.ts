import { describe, expect, test } from 'vitest'
import { carving, formatLink, LINK_FORMATS, linkWriting, setLinkWriting } from '../src/api'
describe('the way a link is written', () => {
  test('keeps the format it was set to, a wikilink until then', () => {
    expect(linkWriting()).toBe('wikilink')
    setLinkWriting('relative')
    expect(linkWriting()).toBe('relative')
    setLinkWriting('wikilink')
  })
  test('writes one target in each format', () => {
    const target = { name: 'Plan', path: 'Work/Plan.md', from: 'Home/Today.md' }
    expect(LINK_FORMATS.map((format) => formatLink(target, format))).toEqual([
      '[[Plan]]',
      '[Plan](Plan.md)',
      '[Plan](../Work/Plan.md)',
      '[Plan](Work/Plan.md)',
    ])
    expect(formatLink({ name: 'Plan', embed: true, fragment: 'Goals' }, 'wikilink')).toBe('![[Plan#Goals]]')
  })
})
test('a split or extract points the links that crossed the cut by fragment alone at the note now holding it', async () => {
  const { extracted, splitAt } = await carving()
  const text = [
    '# Plan',
    '',
    'See [[#Later]], [[#^blk]], [x](#later), [[#Plan]] and [[#Gone]].',
    '',
    '## Later',
    '',
    'back to [[#Plan]] and [[#Later]]',
    '',
    'kept ^blk',
    '',
  ].join('\n')
  const at = text.indexOf('## Later')
  expect(splitAt(text, at, 'Untitled', undefined, 'Plan')).toEqual({
    kept: '# Plan\n\nSee [[Later#Later]], [[Later#^blk]], [x](Later.md#later), [[#Plan]] and [[#Gone]].\n\n[[Later]]\n',
    taken: '## Later\n\nback to [[Plan#Plan]] and [[#Later]]\n\nkept ^blk\n',
    name: 'Later',
  })
  expect(splitAt(text, at, 'Untitled')?.taken).toBe('## Later\n\nback to [[#Plan]] and [[#Later]]\n\nkept ^blk\n')
  const cut = extracted(text, at, text.length, 'Untitled', 'Soon', 'Plan')
  expect(cut?.kept).toContain('See [[Soon#Later]], [[Soon#^blk]], [x](Soon.md#later), [[#Plan]] and [[#Gone]].')
  expect(cut?.taken).toContain('back to [[Plan#Plan]] and [[#Later]]')
})
