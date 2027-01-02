import { SvelteMap } from 'svelte/reactivity'
import { askSheet, onceLoaded, type Source, unawaited, pressLoaded } from '@orden/contracts'
import { byAi, documentOf, type EditorView, type SharedDoc, type Text, typedOver } from '@orden/editor'
import { Draft } from '../../drafts/src/api'
import { wroteWithAi } from '../../history/src/api'
import { views } from '../../panes/src/api'
import { workspace } from '../../workspace/src/api'
import { carried, type ContextKind, insertion } from './quick'
import { type Thread, type Turn, ai } from '../../ai-providers/src/api'
import { asksIn } from './chat/asks'
import { textOf } from './chat/transcript'
import { noteInFront, SELECTION_CHIP, selectionHere } from './store/around'
import type { Around } from './store/gather'
import type { Mention } from './store/mentions'
import { writerIn } from './store/models.svelte'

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
  live?: boolean
}
function saidOf(turn: Turn, live: boolean): Said {
  if (turn.role === 'you') return { role: 'you', text: turn.draft?.text ?? '' }
  return { role: 'model', text: textOf(turn.parts, '\n\n'), live }
}
const nothing = (): Around => ({ front: null, selection: '', picked: null })
const chatStore = onceLoaded<Chat>(() => import('./store/chat.svelte').then((one) => one.chat))
const pasted = new SvelteMap<string, Mention[]>()
class Talk {
  private readonly key: string
  private readonly words: Draft
  context = $state.raw<Context | null>(null)
  thread = $state.raw<Thread | null>(null)
  unwatch: (() => void) | null = null
  failed = $state<string | null>(null)
  loading = false
  source = $state.raw<Source>('chat')
  target: { view: EditorView; at: number; doc: Text; shows: SharedDoc | null } | null = null
  constructor(about: string | null) {
    this.key = about === null ? 'ai-quick' : `ai-side:${about}`
    this.words = new Draft(this.key)
  }
  get texts(): Mention[] {
    return pasted.get(this.key) ?? []
  }
  set texts(texts: Mention[]) {
    pasted.set(this.key, texts)
  }
  get question(): string {
    return this.words.value
  }
  set question(text: string) {
    this.words.value = text
  }
  clear() {
    this.question = ''
    pasted.delete(this.key)
  }
}
class Quick {
  open = $state(false)
  of = $state<string | null>(null)
  now = $state.raw(new Talk(null))
  private chat = $state.raw<Chat | null>(null)
  constructor(readonly docked = false) {}
  get ready(): boolean {
    return ai.providerFor('ask') !== null
  }
  private get watched() {
    const { thread } = this.now
    return thread && this.chat?.watched[thread.id]
  }
  private get drawn(): readonly Turn[] {
    return this.watched?.turns ?? []
  }
  get turns(): Said[] {
    const { thread } = this.now
    if (!this.chat || !thread) return []
    const said = this.drawn
      .map((one) => saidOf(one, one.id === this.watched?.answer))
      .filter((one) => one.role === 'you' || one.text)
    const pending = this.chat.pending[thread.id]
    return pending !== undefined ? [...said, { role: 'you', text: pending.text }] : said
  }
  get asked() {
    return asksIn(this.now.thread?.id, this.drawn)
  }
  get running(): boolean {
    const { thread } = this.now
    return !!thread && !!this.chat?.running.includes(thread.id)
  }
  get working(): boolean {
    const { thread } = this.now
    return !!thread && !!this.chat?.working(thread.id)
  }
  get trouble(): string | null {
    if (this.running) return null
    const parts = this.drawn.at(-1)?.parts ?? []
    const notice = parts.filter((part) => part.kind === 'notice' && part.code === 'error').at(-1)
    return notice?.kind === 'notice' ? notice.text : this.now.failed
  }
  show() {
    if (this.open) {
      this.close()
      return
    }
    void askSheet('quick-question')
    this.reset()
    this.gather(this.now)
    this.open = true
  }
  close() {
    this.open = false
    if (this.docked) return
    this.now.clear()
    this.reset()
  }
  aside(main: Thread) {
    if (this.of !== main.id) {
      this.of = main.id
      this.reset()
      const label = main.title || 'This chat'
      if (main.turns.length) {
        const chip: Mention = { kind: 'thread', id: main.id, label, space: main.space }
        this.now.context = { kind: 'thread', name: label, around: nothing(), chips: [chip] }
      }
    }
    this.open = true
  }
  end() {
    this.close()
    this.of = null
    this.reset()
  }
  forget(chat: string) {
    if (this.of === chat) this.end()
    new Talk(chat).clear()
  }
  private reset() {
    this.now.unwatch?.()
    this.now = new Talk(this.of)
  }
  private gather(talk: Talk) {
    const tab = workspace.panelTab
    if (!tab) return
    if (tab.kind === 'web') {
      const chip: Mention = { kind: 'tab', id: tab.id, label: tab.shown }
      talk.context = { kind: 'page', name: tab.shown, around: nothing(), chips: [chip] }
      return
    }
    if (tab.kind !== 'note') return
    const view = views.of(workspace.panes.focusedId)
    if (view) talk.target = { view, at: view.state.selection.main.to, doc: view.state.doc, shows: documentOf(view) }
    const front = noteInFront(workspace.activeSpace?.root ?? null)
    const picked = selectionHere()
    const around: Around = { front, selection: picked.text, picked: picked.picked }
    talk.source = { note: picked.picked ?? tab.note }
    if (picked.text) {
      const name = picked.text.slice(0, 120)
      talk.context = { kind: 'selection', name, around, chips: [SELECTION_CHIP] }
    } else if (front?.text.trim()) {
      talk.context = { kind: 'note', name: front.name, around, chips: [] }
    }
  }
  take(label: string, text: string) {
    this.now.failed = null
    this.now.texts = [...this.now.texts, { kind: 'words', id: crypto.randomUUID(), label, text }]
  }
  stop() {
    if (this.now.thread) this.chat?.stopIn(this.now.thread.id)
  }
  askBeside(words: string): Promise<void> {
    const { now } = this
    const { question, texts } = now
    now.question = words
    now.texts = []
    const asked = this.ask()
    now.question = [now.question, question].filter((one) => one.trim()).join('\n\n')
    now.texts = texts
    return asked
  }
  async ask() {
    const talk = this.now
    const { texts, context } = talk
    const question = talk.question.trim()
    if ((!question && !texts.length) || this.running || talk.loading || !this.ready) return
    talk.question = ''
    talk.texts = []
    talk.context = null
    talk.failed = null
    talk.loading = true
    const back = () => {
      talk.question = [question, talk.question].filter((one) => one.trim()).join('\n\n')
      talk.texts = [...texts, ...talk.texts]
      talk.context = context
    }
    const chat = await pressLoaded(chatStore)
      .catch((error: unknown) => {
        back()
        throw error
      })
      .finally(() => (talk.loading = false))
    this.chat = chat
    const held = talk.thread
    const chips = [...(context?.chips ?? []), ...texts]
    const around = context?.around ?? nothing()
    const { thread, ended } = held
      ? { thread: held, ended: chat.sendIn(held, question, chips, around) }
      : chat.startHere(question, chips, around)
    if (!held && this.now === talk) {
      talk.thread = thread
      talk.unwatch = chat.watch(thread)
    }
    const end = await ended
    const seen = this.now === talk
    if (seen) unawaited(chat.saw(thread.id))
    if (end.stop !== 'error' || end.turn || !end.error) return
    if (!seen) {
      chat.backInField({ text: question, chips: texts })
      return
    }
    talk.failed = end.error
    back()
    if (held) return
    talk.unwatch?.()
    talk.thread = null
  }
  async continueInPanel() {
    const { thread } = this.now
    if (!thread || !workspace.offers('ask')) return
    this.end()
    const [chat, { revealChat }] = await Promise.all([chatStore(), import('./store/reveal')])
    revealChat()
    await chat.openThread(thread.id)
  }
  async addToNote(text: string) {
    const { target } = this.now
    const by = writerIn({ turns: [...this.drawn] })
    const view = target?.view
    if (view?.dom.isConnected && !view.state.readOnly && documentOf(view) === target?.shows) {
      const doc = view.state.doc.toString()
      const at = view.state.doc === target.doc ? target.at : carried(target.doc.toString(), doc, target.at)
      const { from, words, trail } = insertion(doc, Math.min(at, doc.length), text)
      view.dispatch(typedOver({ from }, words, byAi(by, 'input.paste'), trail))
      this.close()
      view.focus()
      return
    }
    const { pad } = await import('../../scratchpad/src/api')
    const path = await (await pad()).append(text)
    wroteWithAi(() => path, by)
    this.close()
  }
}
export const quick = new Quick()
export const side = new Quick(true)
