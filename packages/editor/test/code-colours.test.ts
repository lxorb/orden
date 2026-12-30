import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { Tag, tags } from '@lezer/highlight'
import { codeHighlighter } from '@orden/markdown/highlight'
import { expect, test } from 'vitest'

test('the page has a colour for every class that marks code', () => {
  const css = readFileSync(fileURLToPath(new URL('../../themes/src/document.css', import.meta.url)), 'utf8')
  const all: unknown[] = Object.values(tags)
  const classes = all.flatMap((tag) => (tag instanceof Tag ? (codeHighlighter.style([tag]) ?? []) : []))
  expect(classes.length).toBeGreaterThan(10)
  for (const one of classes) expect(css).toContain(`#write .${one}`)
})
