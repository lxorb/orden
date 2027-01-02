import { askSheet, type CommandExtension, type Source } from '@orden/contracts'
import {
  byAi,
  documentOf,
  type EditorView,
  type Landing,
  later,
  type SharedDoc,
  sourceHere,
  typedOver,
} from '@orden/editor'
import { systemLocale } from '../../platform/src/api'
import { message } from '../../ui-kit/src/api'
import { complete, wasStopped, ai, type Provider } from '../../ai-providers/src/api'
import { agentsMayRead, SHUT_TO_AGENTS } from './store/around'
import { defaultLanguage, nameOfLanguage, rewriteMessages, stillThere, type Verb } from './rewrite'

interface Chosen {
  source: Source
  shows: SharedDoc | null
  text: string
  land: Landing
}
class Attempt {
  after = $state('')
  is = $state<'running' | 'whole' | 'cut'>('running')
  trouble = $state<string | null>(null)
  readonly stopper = new AbortController()
  constructor(
    readonly verb: Verb,
    readonly by: string,
  ) {}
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
    this.chosen = {
      source: sourceHere(view.state),
      shows: documentOf(view),
      text: view.state.doc.sliceString(from, to),
      land: later(view, undefined, true),
    }
    this.language = defaultLanguage(systemLocale())
  }
  run(verb: Verb) {
    const { chosen } = this
    if (!chosen) return
    this.now?.stopper.abort()
    const provider = ai.providerFor('rewrite')
    const now = new Attempt(verb, provider?.name ?? '')
    this.now = now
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
    if (this.replaced(chosen, insert, now.by)) this.close()
    else now.trouble = 'The words chosen are no longer in the note, so nothing was replaced.'
  }
  private replaced(chosen: Chosen, insert: string, by: string): boolean {
    let replaced = false
    chosen.land((state) => {
      const there = state.readOnly ? null : stillThere(state.doc.toString(), state.selection.main, chosen.text)
      if (!there) return null
      replaced = true
      const { changes, selection, userEvent } = typedOver(there, insert, byAi(by, 'rewrite'))
      return { changes, selection: { anchor: there.from, head: selection.head }, userEvent }
    })
    return replaced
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
