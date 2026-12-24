import { frontMatterBlock } from '@orden/markdown/front-matter'
import { views } from '../../../panes/src/api'
import { workspace } from '../../../workspace/src/api'
import { LANGUAGES, type Verb } from '../rewrite'

export function languageIn(typed: string, inEnglish: (id: string) => string = englishName): string | null {
  const want = typed.trim().toLowerCase()
  const said = ({ id, name }: { id: string; name: string }) =>
    [id, name].some((one) => one.toLowerCase() === want) || inEnglish(id).toLowerCase() === want
  return want ? (LANGUAGES.find(said)?.id ?? null) : null
}
function englishName(id: string): string {
  try {
    return new Intl.DisplayNames(['en'], { type: 'language' }).of(id) ?? id
  } catch {
    return id
  }
}
export async function rewrite(verb: Verb, language = ''): Promise<void> {
  const view = views.of(workspace.panes.focusedId)
  if (!view || view.state.readOnly) return
  if (view.state.selection.main.empty) {
    const doc = view.state.doc.toString()
    const from = frontMatterBlock(doc)?.to ?? 0
    if (from >= doc.length) return
    view.dispatch({ selection: { anchor: from, head: doc.length } })
  }
  const { rewriting } = await import('../rewriting.svelte')
  rewriting.show(view)
  rewriting.language = languageIn(language) ?? rewriting.language
  rewriting.run(verb)
}
function about(named = ''): string {
  const name = named.trim().replace(/^\[\[|\]\]$/g, '')
  return name ? `the note [[${name}]]` : 'the selection, or the note in front if nothing is selected'
}
export const explainPrompt = (): string =>
  `Explain ${about()}: what it means and why, briefly, in the language it is written in.`
export const summarizePrompt = (named: string): string =>
  [
    `Write a summary of ${about(named)} of a few sentences,`,
    'and add it to that note under its first heading (at the top where it has none) with edit_note.',
    'Change nothing else in it.',
  ].join(' ')
export const reviewPrompt = (target: string): string =>
  target.trim().toLowerCase() === 'changes'
    ? 'Review the changes you made to notes in this thread: say what is wrong or missing in each, and fix what should be fixed with edit_note.'
    : [
        `Review ${about(target)} for clarity, for claims that need support, and for structure.`,
        'Make each suggestion as a small edit to the note with edit_note, so it can be kept or undone one by one,',
        'and list them briefly in your answer.',
      ].join(' ')
