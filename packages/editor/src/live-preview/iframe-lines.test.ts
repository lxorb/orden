// @vitest-environment jsdom
import { expect, test } from 'vitest'
import '@orden/markdown/eager'
import { renderMarkdown } from '@orden/markdown'
import { noteView } from '../../test/notes'

test.each([
  '<iframe src="https://example.com/map" height="300">\n</iframe>\n\nWords.\n\nend',
  '<iframe\n  src="https://example.com/map"\n  height="300"></iframe>\n\nWords.\n\nend',
])('%j is a card in the reading view, and in Live Preview with the caret elsewhere', (note) => {
  expect(renderMarkdown(note)).toContain('embed-web')
  const { contentDOM } = noteView(`${note}‸`)
  expect(contentDOM.querySelector('.embed-web')).not.toBeNull()
  expect(contentDOM.textContent).not.toContain('<iframe')
})
