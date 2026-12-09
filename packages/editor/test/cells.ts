import { EditorView } from '@codemirror/view'
import { afterEach, beforeAll } from 'vitest'
import { editorState, type StateOptions } from '../src/editor'
import { parsed } from './parsed'
import './table-loaded'
import { noRects } from './views'

const open: EditorView[] = []
beforeAll(noRects)
afterEach(() => {
  for (const view of open.splice(0)) view.destroy()
})
export function tableCell(source: string, options: Partial<StateOptions> = {}, below = ''): HTMLElement {
  const doc = `intro\n\n| name | note |\n| - | - |\n| ${source} | plain |\n\n${below}\nend\n`
  const view = new EditorView({
    state: parsed(editorState({ doc, selection: { anchor: doc.length }, ...options })),
    parent: document.body,
  })
  open.push(view)
  const cell = view.contentDOM.querySelector<HTMLElement>('td')
  if (!cell) throw new Error('no drawn cell')
  return cell
}
export function drawnCell(source: string): string {
  return tableCell(source)
    .innerHTML.replace(/<!--\d+ \d+-->/g, '')
    .replace(/<a\b[^>]*>/g, (tag) => {
      const href = / data-href="([^"]*)"/.exec(tag)?.[1]
      return href ? `<a href="${href}">` : '<a>'
    })
}
