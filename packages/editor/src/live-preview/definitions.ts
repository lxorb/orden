import type { EditorState } from '@codemirror/state'
import type { SyntaxNode } from '@lezer/common'
import { linkDestination } from '../links'
import { labelKey, linkAddress, linkBrackets, oncePerTree } from '../nodes'

const ABBREVIATION = /^\*\[([^\]\n]+)\]:[ \t]*(.*)$/
const CONTAINERS = new Set(['Document', 'Blockquote', 'BulletList', 'OrderedList', 'ListItem'])
interface Definitions {
  links: Map<string, string>
  abbreviations: Map<string, string>
}
export const definitions = oncePerTree(({ doc }, tree): Definitions => {
  const found: Definitions = { links: new Map(), abbreviations: new Map() }
  tree.iterate({
    enter: (ref) => {
      if (ref.name === 'AbbrevDef') {
        const [, term, words = ''] = ABBREVIATION.exec(doc.sliceString(ref.from, ref.to).trim()) ?? []
        if (term?.trim()) found.abbreviations.set(term.trim(), words.trim())
        return false
      }
      if (ref.name !== 'LinkReference') return CONTAINERS.has(ref.name)
      const written = ref.node.getChild('LinkLabel')
      const url = ref.node.getChild('URL')
      if (!written) return false
      const key = labelKey(doc.sliceString(written.from + 1, written.to - 1))
      if (!found.links.has(key)) {
        found.links.set(key, url ? linkDestination(doc.sliceString(url.from, url.to)) : '')
      }
      return false
    },
  })
  return found
})
function definitionOf(state: EditorState, label: string): string | undefined {
  return definitions(state).links.get(labelKey(label))
}
export function referenceOf(
  state: EditorState,
  link: SyntaxNode,
): { target: string | undefined; label: SyntaxNode | null } | null {
  const brackets = linkBrackets(link)
  if (!brackets || linkAddress(link) || link.getChildren('LinkMark').length > 2) return null
  const label = link.getChild('LinkLabel')
  const named = label && label.to - label.from > 2
  const key = named
    ? state.doc.sliceString(label.from + 1, label.to - 1)
    : state.doc.sliceString(brackets.open.to, brackets.close.from)
  return { target: definitionOf(state, key), label }
}
export function unlinked(state: EditorState, link: SyntaxNode): boolean {
  if (link.name !== 'Link' && link.name !== 'Image') return false
  const reference = referenceOf(state, link)
  return reference !== null && reference.target === undefined
}
