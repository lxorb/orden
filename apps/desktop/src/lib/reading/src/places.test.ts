// @vitest-environment jsdom
import { renderMarkdown } from '@orden/markdown'
import { expect, test } from 'vitest'
import { pageOf } from './spot'

test('every block of the page is at the line that wrote it, whatever stands between', () => {
  const blocks = [
    'Words over a rule',
    '---',
    '# One',
    '- item\n  # In an item',
    '> # Quoted',
    '```sh\n# a comment\n```',
    '%%\n## Not drawn\n%%',
    '<div>\n# Raw\n</div>',
    '#',
    '## Last',
  ]
  const text = `---\ntitle: x\n---\n\n${blocks.join('\n\n')}\n`
  const page = document.createElement('article')
  for (const ending of ['\n', '\r\n']) {
    const written = text.replace(/\n/g, ending)
    page.innerHTML = renderMarkdown(written, { lines: true, toc: true })
    const { blocks: found } = pageOf(page, written)
    const drawn = blocks.filter((one) => !one.startsWith('%%')).map((one) => one.split('\n')[0] ?? '')
    expect(found.map(({ from }) => written.slice(from).split(/\r?\n/)[0])).toEqual(drawn)
    expect(found.at(-1)?.element.outerHTML).toContain('Last')
  }
})
