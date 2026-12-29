import { OrdenWidget } from './widget'
import { syntaxTree } from '@codemirror/language'
import type { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { rowsOf, withoutBlockIds } from '@orden/markdown/links'
import { element } from '../element'
import { headingLevel, headingText } from '../headings'

export interface Heading {
  level: number
  text: string
  from: number
}
const NO_HEADINGS_INSIDE = new Set([
  'Paragraph',
  'FencedCode',
  'CodeBlock',
  'Table',
  'HTMLBlock',
  'CommentBlock',
  'FrontMatter',
])
export function headings(state: EditorState): Heading[] {
  const found: Heading[] = []
  const rows = rowsOf(state.doc.toString())
  syntaxTree(state).iterate({
    enter: (node) => {
      const level = headingLevel(node.name)
      if (level === null) return !NO_HEADINGS_INSIDE.has(node.name)
      const line = state.doc.lineAt(node.from)
      const own = withoutBlockIds(rows[line.number - 1]?.shown.slice(node.from - line.from) ?? '')
      found.push({ level, text: headingText(own), from: node.from })
      return false
    },
  })
  return found
}
export class TocWidget extends OrdenWidget {
  constructor(private readonly entries: Heading[]) {
    super(JSON.stringify(entries.map(({ level, text }) => [level, text])))
  }
  toDOM(view: EditorView) {
    if (!this.entries.length) return element('nav', 'orden-toc orden-toc-empty')
    const nav = element('nav', 'orden-toc')
    const top = this.entries.reduce((least, entry) => Math.min(least, entry.level), Infinity)
    for (const [index, entry] of this.entries.entries()) {
      const link = element('a', 'is-link', { href: '#' }, entry.text)
      link.style.paddingLeft = `${(entry.level - top) * 1.1}em`
      link.addEventListener('mousedown', (event) => {
        event.preventDefault()
        const now = headings(view.state)
        const same = (one: Heading | undefined) => one?.text === entry.text && one.level === entry.level
        const at = (same(now[index]) ? now[index] : now.find(same))?.from
        if (at === undefined) return
        view.dispatch({
          selection: { anchor: at },
          effects: EditorView.scrollIntoView(at, { y: 'start', yMargin: 72 }),
          userEvent: 'select',
        })
        view.focus()
      })
      nav.append(link)
    }
    return nav
  }
}
