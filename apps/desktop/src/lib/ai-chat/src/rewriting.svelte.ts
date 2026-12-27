import { askSheet, type CommandExtension } from '@orden/contracts'
import { documentOf, type EditorView, type SharedDoc, typedOver } from '@orden/editor'
import { systemLocale } from '../../platform/src/api'
import { message } from '../../ui-kit/src/api'
import { complete, wasStopped, ai, type Provider } from '../../ai-providers/src/api'
import { agentsMayRead, SHUT_TO_AGENTS } from './store/around'
import { defaultLanguage, nameOfLanguage, rewriteMessages, stillThere, type Verb } from './rewrite'

interface Chosen {
  view: EditorView
  shows: SharedDoc | null
  from: number
  to: number
  text: string
}
class Attempt {
  after = $state('')
  is = $state<'running' | 'whole' | 'cut'>('running')
  trouble = $state<string | null>(null)
  readonly stopper = new AbortController()
  constructor(readonly verb: Verb) {}
  refused(why: string): void {
    this.trouble = why
    this.is = 'cut'
  }
}
class Rewriting {
  chosen = $state.raw<Chosen | null>(null)
  now = $state.raw<Attempt | null>(null)
  language = $state('en')
  show(view: EditorView) {
    const { empty, from, to } = view.state.selection.main
    if (empty || view.state.readOnly) return
    void askSheet('rewrite')
    this.close()
    this.chosen = { view, shows: documentOf(view), from, to, text: view.state.doc.sliceString(from, to) }
    this.language = defaultLanguage(systemLocale())
  }
  run(verb: Verb) {
    const { chosen } = this
    if (!chosen) return
    this.now?.stopper.abort()
    const now = new Attempt(verb)
    this.now = now
    const provider = ai.providerFor('rewrite')
    if (!provider) now.refused('Add an AI provider in Settings first.')
    else if (!agentsMayRead(chosen.shows)) now.refused(SHUT_TO_AGENTS)
    else void this.ask(now, provider, chosen.text)
  }
  private ask(now: Attempt, provider: Provider, text: string): Promise<unknown> {
    return complete({
      provider,
      model: provider.model,
      messages: rewriteMessages(now.verb, nameOfLanguage(this.language), text),
      stream: (piece) => (now.after += piece),
      signal: now.stopper.signal,
    }).then(
      () => (now.is = 'whole'),
      (error: unknown) => {
        if (wasStopped(error)) now.is = 'cut'
        else now.refused(message(error, 'The model did not answer.'))
      },
    )
  }
  accept() {
    const { chosen, now } = this
    const insert = now?.after.trim()
    if (!chosen || !insert || now?.is !== 'whole') return
    const { view } = chosen
    const there =
      view.dom.isConnected && !view.state.readOnly && documentOf(view) === chosen.shows
        ? stillThere(view.state.doc.toString(), chosen, chosen.text)
        : null
    if (!there) {
      now.trouble = 'The words chosen are no longer in the note, so nothing was replaced.'
      return
    }
    const { changes, selection } = typedOver(there, insert)
    view.dispatch({ changes, selection: { anchor: there.from, head: selection.head } })
    view.focus()
    this.close()
  }
  close() {
    this.now?.stopper.abort()
    this.now = null
    this.chosen = null
  }
}
export const rewriting = new Rewriting()
export function rewriteRows(view?: object): CommandExtension[] {
  return view
    ? [
        {
          id: 'rewrite',
          touches: 'note',
          agents: 'reader',
          label: 'Rewrite…',
          run: () => rewriting.show(view as EditorView),
        },
      ]
    : []
}
