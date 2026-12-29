import type { Completion, CompletionContext, CompletionResult } from '@codemirror/autocomplete'
import type { EditorView } from '@codemirror/view'
import { mentionOf } from '@orden/markdown/escapes'
import { NOT_PROSE } from './code'
import { enclosingNamed, nodeAt } from './nodes'
import { noteIndex, type PersonOffered } from './wikilink/notes'

const TYPED = /(?<![\p{L}\p{N}_/.@+-])@[^\s@]*$/u
const NO_MENTION = new Set([...NOT_PROSE, 'PercentComment', 'Link'])
export interface PersonRow extends Completion {
  person: PersonOffered
}
const insert = (words: string) => (view: EditorView, _row: Completion, from: number, to: number) => {
  view.dispatch({
    changes: { from: from - 1, to, insert: words },
    selection: { anchor: from - 1 + words.length },
    userEvent: 'input.complete',
  })
}
const rowOf = (person: PersonOffered): PersonRow => ({
  label: person.name,
  person,
  apply: insert(`${mentionOf(person.name, person.id)} `),
})
export function peopleCompletions(
  context: CompletionContext,
): CompletionResult | Promise<CompletionResult | null> | null {
  const { people } = context.state.facet(noteIndex)
  const typed = people ? context.matchBefore(TYPED) : null
  if (!people || !typed || enclosingNamed(nodeAt(context.state, context.pos, -1), NO_MENTION)) return null
  const from = typed.from + 1
  const listed = (found: readonly PersonOffered[]) => ({ from, options: found.map(rowOf) })
  const found = people.offered()
  return found instanceof Promise ? found.then(listed) : listed(found)
}
