import { expect, test } from 'vitest'
import { readsLongLines } from '../../../scripts/growth'
import { cellRenderer, renderMarkdown } from './index'

test('the cost of drawing words grows with their length', () => {
  readsLongLines((line) => renderMarkdown(line))
})
test.each(['constructor', '__proto__', 'toString', 'hasOwnProperty'])('%s is a name like any other', (name) => {
  const words = `[${name}] [a][${name}] ![${name}] [^${name}] :${name}: #${name} [[${name}]] \`${name}\` ^${name}`
  const note = `---\n${name}: 1\n---\n${words}\n\n> [!${name}]\n> b\n\n| ${name} |\n| - |\n| ${words} |`
  const defined = `\n\n[${name}]: https://${name.replaceAll('_', '')}.test\n[^${name}]: c\n*[${name}]: d\n`
  for (const source of [note, `${note}\n\n[r]: https://r.test`, note + defined]) {
    const html = renderMarkdown(source, { toc: true, blockAnchors: true, footnotes: true })
    expect(html).toContain(name)
    expect(html).not.toMatch(/undefined|native code|\[object/)
    expect(html.includes('.test"')).toBe(source.endsWith(defined))
  }
  for (const known of [undefined, { links: new Map(), abbreviations: new Map() }]) {
    const cell = cellRenderer({})(words, known)
    expect(cell).toContain(`<code>${name}</code>`)
    expect(cell).not.toMatch(/undefined|native code|\[object|class="url"/)
  }
})
