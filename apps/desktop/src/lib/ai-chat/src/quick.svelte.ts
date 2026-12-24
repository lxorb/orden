import { door } from '@orden/markdown/door'
import { askSheet, unawaited, pressLoaded } from '@orden/contracts'
import { documentOf, type EditorView, type SharedDoc, type Text } from '@orden/editor'
import { views } from '../../panes/src/api'
import { workspace } from '../../workspace/src/api'
import { carried, type ContextKind, insertion } from './quick'
import { type Part, type Thread, type Turn, ai } from '../../ai-providers/src/api'
import { textOf } from './chat/transcript'
import type { Ended } from './commands/types'
import { noteInFront, SELECTION_CHIP, selectionHere } from './store/around'
import type { Around } from './store/gather'
import type { Mention } from './store/mentions'

type Chat = (typeof import('./store/chat.svelte'))['chat']
interface Context {
  kind: ContextKind
  name: string
  around: Around
  chips: Mention[]
}
interface Said {
  role: 'you' | 'model'
  text: string
}
function saidOf(turn: Turn): Said {
  if (turn.role === 'you') return { role: 'you', text: turn.draft?.text ?? '' }
  return { role: 'model', text: textOf(turn.parts, '\n\n') }
}
const chatStore = door<Chat>(() => import('./store/chat.svelte').then((one) => one.chat))
class Quick {
  open = $state(false)
  of = $state<string | null>(null)
  question = $state('')
  context = $state.raw<Context | null>(null)
  texts = $state.raw<Mention[]>([])
  thread = $state.raw<Thread | null>(null)
  private chat = $state.raw<Chat | null>(null)
  private failed = $state<string | null>(null)
  private session = 0
  private loading = false
  private target: { view: EditorView; at: number; doc: Text; shows: SharedDoc | null } | null = null
  constructor(readonly docked = false) {}
  get ready(): boolean {
    return ai.providerFor('ask') !== null
  }
  private get drawn(): readonly Turn[] {
    const thread = this.thread
    return thread ? (this.chat?.watched[thread.id] ?? []) : []
  }
  get turns(): Said[] {
    const thread = this.thread
    if (!this.chat || !thread) return []
    const said = this.drawn.map(saidOf).filter((one) => one.role === 'you' || one.text)
    const pending = this.chat.pending[thread.id]
    return pending !== undefined ? [...said, { role: 'you', text: pending.text }] : said
  }
  get asked(): Extract<Part, { kind: 'tool' }>[] {
    return this.drawn.flatMap((turn) =>
      turn.parts.flatMap((part) => (part.kind === 'tool' && part.state === 'asking' ? [part] : [])),
    )
  }
  get running(): boolean {
    return !!this.thread && !!this.chat?.running.includes(this.thread.id)
  }
  get working(): boolean {
    return !!this.thread && !!this.chat?.working(this.thread.id)
  }
  get trouble(): string | null {
    if (this.running) return null
    const parts = this.drawn.at(-1)?.parts ?? []
    const notice = parts.filter((part) => part.kind === 'notice' && part.code === 'error').at(-1)
    return notice?.kind === 'notice' ? notice.text : this.failed
  }
  show() {
    if (this.open) {
      this.close()
      return
    }
    void askSheet('quick-question')
    this.reset()
    this.gather()
    this.open = true
  }
  close() {
    this.open = false
    if (!this.docked) this.reset()
  }
  aside(main: Thread) {
    if (this.of !== main.id) {
      this.reset()
      this.of = main.id
      const label = main.title || 'This chat'
      if (main.turns.length) {
        const chip: Mention = { kind: 'thread', id: main.id, label, space: main.space }
        this.context = { kind: 'thread', name: label, around: nothing(), chips: [chip] }
      }
    }
    this.open = true
  }
  end() {
    this.open = false
    this.of = null
    this.reset()
  }
  private reset() {
    if (this.thread) this.chat?.unwatch(this.thread)
    this.session += 1
    this.question = ''
    this.context = null
    this.texts = []
    this.target = null
    this.thread = null
    this.failed = null
  }
  private gather() {
    const tab = workspace.panelTab
    if (!tab) return
    if (tab.kind === 'web') {
      const chip: Mention = { kind: 'tab', id: tab.id, label: tab.shown }
      this.context = { kind: 'page', name: tab.shown, around: nothing(), chips: [chip] }
      return
    }
    if (tab.kind !== 'note') return
    const view = views.of(workspace.panes.focusedId)
    const range = view?.state.selection.main
    if (view)
      this.target = {
        view,
        at: range?.to ?? 0,
        doc: view.state.doc,
        shows: documentOf(view),
      }
    const front = noteInFront(workspace.activeSpace?.root ?? null)
    const picked = selectionHere()
    const around: Around = { front, selection: picked.text, picked: picked.picked }
    if (picked.text) {
      const name = picked.text.slice(0, 120)
      this.context = { kind: 'selection', name, around, chips: [SELECTION_CHIP] }
    } else if (front?.text.trim()) {
      this.context = { kind: 'note', name: front.name, around, chips: [] }
    }
  }
  drop() {
    this.context = null
  }
  take(label: string, text: string) {
    this.failed = null
    this.texts = [...this.texts, { kind: 'words', id: crypto.randomUUID(), label, text }]
  }
  refuse(why: string) {
    this.failed = why
  }
  dropText(id: string) {
    this.texts = this.texts.filter((one) => one.id !== id)
  }
  stop() {
    if (this.thread) this.chat?.stopIn(this.thread.id)
  }
  async ask() {
    const question = this.question.trim()
    const texts = this.texts
    if ((!question && !texts.length) || this.running || this.loading || !this.ready) return
    this.question = ''
    this.texts = []
    this.failed = null
    const session = this.session
    const thread = this.thread
    const context = thread ? null : this.context
    if (!thread) this.context = null
    this.loading = true
    const back = () => {
      this.question = [question, this.question].filter((one) => one.trim()).join('\n\n')
      this.texts = [...texts, ...this.texts]
      if (!thread) this.context = context
    }
    const chat = await pressLoaded(chatStore)
      .catch((error: unknown) => {
        if (session === this.session) back()
        throw error
      })
      .finally(() => (this.loading = false))
    this.chat = chat
    const here = session === this.session
    let asked: Thread
    let ended: Promise<Ended>
    if (thread) {
      asked = thread
      ended = chat.sendIn(thread, question, texts, nothing())
    } else {
      const chips = [...(context?.chips ?? []), ...texts]
      const started = chat.startHere(question, chips, context?.around ?? nothing())
      asked = started.thread
      ended = started.ended
      if (here) {
        this.thread = asked
        chat.watch(asked)
      }
    }
    const end = await ended
    const seen = here && this.thread === asked
    if (seen) unawaited(chat.saw(asked.id))
    if (end.stop !== 'error' || end.turn || !end.error) return
    if (!seen) {
      chat.backInField({ text: question, chips: texts })
      return
    }
    this.failed = end.error
    back()
    if (thread) return
    chat.unwatch(asked)
    this.thread = null
  }
  async continueInPanel() {
    const thread = this.thread
    if (!thread || !workspace.offers('ask')) return
    this.end()
    const [chat, { revealChat }] = await Promise.all([chatStore(), import('./store/reveal')])
    revealChat()
    await chat.openThread(thread.id)
  }
  async addToNote(text: string) {
    const target = this.target
    if (
      target &&
      !target.view.state.readOnly &&
      target.view.dom.isConnected &&
      documentOf(target.view) === target.shows
    ) {
      const { view } = target
      const doc = view.state.doc.toString()
      const at = view.state.doc === target.doc ? target.at : carried(target.doc.toString(), doc, target.at)
      const { from, insert, caret } = insertion(doc, Math.min(at, doc.length), text)
      view.dispatch({
        changes: { from, insert },
        selection: { anchor: caret },
        scrollIntoView: true,
        userEvent: 'input.paste',
      })
      this.close()
      view.focus()
      return
    }
    const { pad } = await import('../../scratchpad/src/api')
    await (await pad()).append(text)
    this.close()
  }
}
function nothing(): Around {
  return { front: null, selection: '', picked: null }
}
export const quick = new Quick()
export const side = new Quick(true)
