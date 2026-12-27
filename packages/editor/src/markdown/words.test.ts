import { markdownLanguage } from '@codemirror/lang-markdown'
import type { MarkdownParser } from '@lezer/markdown'
import { expect, test } from 'vitest'
import { readsLongLines } from '../../../../scripts/growth'
import { ordenMarkdownExtensions } from './extensions'

const parser = (markdownLanguage.parser as MarkdownParser).configure(ordenMarkdownExtensions)
const MARKS = /Mark$|^(?:Document|Paragraph)$/
function words(source: string): string[] {
  const out: string[] = []
  parser.parse(source).iterate({
    enter: ({ name, from, to }) => {
      if (!MARKS.test(name)) out.push(`${name} ${source.slice(from, to)}`)
    },
  })
  return out
}
test.each<[string, string[]]>([
  [':+1: :t-rex:', ['Emoji :+1:', 'Emoji :t-rex:']],
  ['a:https://b.c/', ['URL https://b.c/']],
  ['[a[, b]](#c)', ['Link [a[, b]](#c)', 'Link [, b]', 'URL #c']],
  ['[a [b](#c) d](#e)', ['Link [b](#c)', 'URL #c']],
  ['[a][^1]', ['Link [a]', 'FootnoteRef [^1]', 'FootnoteLabel 1']],
  ['[^a b]', ['Link [^a b]']],
  ['[a](b(c)', ['Link [a]']],
  ['http://localhost:1/a and www.a', ['URL http://localhost:1/a']],
  ['www.a.b?c=d www.a.b#e', ['URL www.a.b?c=d', 'URL www.a.b#e']],
  ['http://a_b.c/ http://a.b/c_d', ['URL http://a.b/c_d']],
  ['https://a.b/c\\_ d', ['URL https://a.b/c', 'Escape \\_']],
  ['[https://a.b/\\]](c)', ['Link [https://a.b/\\]](c)', 'URL https://a.b/\\]', 'URL c']],
  ['https://a.b/c] https://a.b/[c]d https://a.b/[c', ['URL https://a.b/c', 'URL https://a.b/[c]d', 'URL https://a.b/']],
  ['https://a.b/?c&amp;', ['URL https://a.b/?c', 'Entity &amp;']],
  ['$5 and $x$', ['InlineMath $x$']],
  ['$5 and\n$x$', ['InlineMath $x$']],
  ['$a\nb$', ['InlineMath $a\nb$']],
  ['$a\\\nb$', ['HardBreak \\\n']],
  ['H~a\\b\\~~', ['Subscript ~a\\b\\~~', 'Escape \\~']],
])('%j holds what the page draws', (source, wanted) => {
  expect(words(source)).toEqual(wanted)
})
test('the cost of reading words grows with their length', () => {
  readsLongLines((line) => parser.parse(line))
})
