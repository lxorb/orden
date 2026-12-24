import { untilLoaded } from '@orden/contracts'
import { SvelteSet } from 'svelte/reactivity'
import { carryIntoEditors, type SharedDoc, StateEffect } from '@orden/editor'
import { type ReviewMark, reviewMarks, setReviewActions, setReviewMarks, setReviewSource } from '@orden/editor/review'
import { agentDocs } from '../../../agent-docs/src/api'
import { busy } from '../../../ui-kit/src/api'
import { asked, insideSpace, notePath, withinSpace, dur, fileThere, onceAFrame } from '../../../platform/src/api'
import { workspace } from '../../../workspace/src/api'
import { type NoteDoc } from '../../../documents/src/api'
import { writeIfAbsent } from '../../../file-writes/src/api'
import { answeringAt, heldThread, onSend, onSent } from '../chat/sends'
import { forgetCutCompaction } from '../chat/threads'
import { readOutside, SUMMED_OUTSIDE, toldTurn } from '../chat/transcript'
import type { Thread, Turn } from '../../../ai-providers/src/api'
import { cutForEdit, switchBranch as switchTail } from './branches'
import {
  agentOf,
  type Change,
  byNote,
  changesOf,
  type Edit,
  type NoteChanges,
  providerOf,
  providersOf,
  type Reviewed,
  reviewedAt,
  reviewedTurns,
} from './changes'
import { markUnmade, redoFile, undoFile } from './file-ops'
import { type FileChange, fileChangesOf, spaceNamed } from './files'
import { type Choice, type Made, planFor, type Plan, type Step } from './plan'
import { summarized } from './summary'
import { engineOf } from '../store/setup'

const { onTracks, putBackIn, trackedAgents, tracksAside, tracksOf, undoSomeIn } = await agentDocs()
export interface ReviewPanel {
  send(text: string, thread: Thread): void
  alone(thread: Thread, work: (signal: AbortSignal) => Promise<'end'>): Promise<unknown>
  fill(thread: Thread, text: string): void
  unfill(thread: Thread, text: string): void
  touched(thread: Thread): void
}
type Taken =
  | { kind: 'edits'; token: string; agents: string[] }
  | { kind: 'made'; id: string; path: string; words: string }
  | { kind: 'file'; file: FileChange }
interface Redo {
  thread: string
  taken: Taken[]
  turns: Turn[] | null
  compaction?: Thread['compaction']
}
interface Went {
  more: number
  short: boolean
}
function saidShort(): void {
  busy.failed('Part of this could not be undone')
}
const FADE = 170
function keyOf(note: NoteDoc): string {
  return note.path ?? `unsaved:${note.key}`
}
function documentOf(path: string): NoteDoc | null {
  return workspace.documents.find((one) => keyOf(one) === path) ?? null
}
function wordsOf(turn: Turn): string {
  return turn.draft?.text ?? ''
}
class Review {
  private version = $state(0)
  readonly kept = new SvelteSet<string>()
  private readonly direct = new SvelteSet<string>()
  private readonly judged = new Set<string>()
  readonly filesDone = new SvelteSet<string>()
  private readonly fading = new SvelteSet<string>()
  listing = $state<string | null>(null)
  sheet = $state.raw<{ thread: Thread; panel: ReviewPanel; turn: string | null } | null>(null)
  redo = $state.raw<Redo | null>(null)
  said = $state<string | null>(null)
  readonly following = new SvelteSet<string>()
  private readonly landed = new Map<string, { id: string; at: number }>()
  private marked = new WeakSet<NoteDoc>()
  private readonly draw = onceAFrame(() => this.pushMarks())
  private saidTimer: ReturnType<typeof setTimeout> | undefined
  constructor() {
    onTracks((agent, path, was) => {
      this.judge(agent, path)
      this.version++
      this.draw()
      if (was === undefined) this.follow(agent, path)
      else this.landedMoved(agent, was, path)
    })
    onSend((thread) => {
      if (this.redo?.thread === thread) this.forgetRedo()
    })
    onSent(() => this.version++)
    setReviewSource((doc) => this.marksOfDoc(doc))
    carryIntoEditors(reviewMarks())
    for (const note of workspace.documents) note.live.announce([StateEffect.appendConfig.of(reviewMarks())])
    setReviewActions((id, keep) => {
      const change = this.edits().find((one) => one.id === id)
      if (!change) return
      if (keep) this.keep([change])
      else void this.undo([change])
    })
  }
  edits(agents = trackedAgents().filter((one) => providerOf(one) !== null), aside = false): Edit[] {
    this.heard()
    const edits: Edit[] = []
    for (const agent of agents) {
      const away = aside ? tracksAside(agent) : []
      for (const [path, track] of [...tracksOf(agent), ...away]) {
        const open = away.some(([, one]) => one === track) ? null : documentOf(path)
        if (open) track.catchUp(open)
        for (const id of track.ids) {
          const thread = track.threadOf(id)
          edits.push({
            id,
            agent,
            path,
            at: track.madeAt(id),
            spots: track.spansOf(id),
            ...(thread ? { thread } : {}),
          })
        }
      }
    }
    return edits
  }
  changes(thread: Reviewed, deleted = true): Change[] {
    const agents = thread.helpers?.length ? undefined : providersOf(thread).map(agentOf)
    return changesOf(thread, this.edits(agents, deleted), answeringAt, this.kept)
  }
  private shown(thread: Reviewed, deleted = false): Change[] {
    return this.changes(thread, deleted).filter((one) => reviewedAt(thread, one.at))
  }
  notes(thread: Reviewed): NoteChanges[] {
    return byNote(this.shown(thread))
  }
  files(thread: Pick<Thread, 'turns'> & { mode?: Thread['mode'] }): FileChange[] {
    this.heard()
    return fileChangesOf(reviewedTurns(thread), this.filesDone)
  }
  plan(thread: Thread, turn: string): Plan | null {
    return planFor(thread, turn, this.changes(thread), this.filesDone)
  }
  keep(changes: readonly Change[] | readonly Edit[]): void {
    for (const change of changes) {
      this.kept.add(change.id)
      this.fading.add(change.id)
    }
    this.draw()
    setTimeout(() => {
      for (const change of changes) this.fading.delete(change.id)
      this.draw()
    }, dur(FADE))
  }
  async undo(changes: readonly Edit[], token?: string): Promise<number> {
    return this.told(await this.take(changes, token))
  }
  private told({ more, short }: Went): number {
    if (more) this.say(more === 1 ? 'and 1 after it' : `and ${more} after it`)
    if (short) saidShort()
    return more
  }
  private async take(changes: readonly Edit[], token?: string): Promise<Went> {
    let more = 0
    let short = false
    for (const [key, group] of this.grouped(changes)) {
      const [agent = '', path = ''] = key.split('\n')
      const asked = new Set(group.map((one) => one.id))
      const went = await undoSomeIn({ id: agent, name: agent }, path, asked, token).catch(
        (error: unknown): string[] => {
          console.warn(`no edits taken back in ${path}: ${String(error)}`)
          return []
        },
      )
      more += went.filter((id) => !asked.has(id)).length
      if ([...asked].some((id) => !went.includes(id))) short = true
    }
    return { more, short }
  }
  async undoAll(thread: Reviewed & Thread, files: readonly FileChange[]): Promise<void> {
    const back = await this.filesBack(thread, files)
    const went = await this.take(this.shown(thread))
    this.told({ ...went, short: went.short || back.short })
  }
  async undoFiles(thread: Thread, files: readonly FileChange[]): Promise<void> {
    this.told({ more: 0, short: (await this.filesBack(thread, files)).short })
  }
  keepAll(thread: Reviewed, files: readonly FileChange[]): void {
    this.keep(this.shown(thread, true))
    this.keepFiles(files)
  }
  keepFiles(files: readonly FileChange[]): void {
    for (const one of files) this.filesDone.add(one.id)
  }
  private async filesBack(thread: Thread, files: readonly FileChange[]): Promise<{ short: boolean }> {
    let short = false
    for (const one of [...files].reverse()) {
      if (await undoFile(one, thread)) this.filesDone.add(one.id)
      else short = true
    }
    return { short }
  }
  private grouped(changes: readonly Edit[]): [string, Edit[]][] {
    const groups: Record<string, Edit[]> = {}
    for (const change of changes) {
      const now = [...tracksOf(change.agent)].find(([, track]) => track.ids.includes(change.id))
      ;(groups[`${change.agent}\n${now?.[0] ?? change.path}`] ??= []).push(change)
    }
    return Object.entries(groups)
  }
  private judge(agent: string, path: string): void {
    const provider = providerOf(agent)
    const track = tracksOf(agent).get(path)
    if (!track || provider === null) return
    for (const id of track.ids) {
      if (this.judged.has(id)) continue
      this.judged.add(id)
      const at = track.madeAt(id)
      const by = track.threadOf(id) ?? answeringAt(provider, at)
      const thread = by ? heldThread(by) : null
      if (thread && !reviewedAt(thread, at)) this.direct.add(id)
    }
  }
  private heard(): number {
    return this.version
  }
  private say(words: string): void {
    this.said = words
    clearTimeout(this.saidTimer)
    this.saidTimer = setTimeout(() => (this.said = null), 3000)
  }
  async show(change: Pick<Edit, 'path' | 'spots'>): Promise<void> {
    if (change.path.startsWith('unsaved:')) return
    await workspace.open(change.path)
    const note = documentOf(change.path)
    const from = change.spots[0]?.from ?? 0
    if (note)
      workspace.goto = {
        path: change.path,
        line: note.live.text.lineAt(Math.min(from, note.live.text.length)).number - 1,
      }
  }
  toggleFollow(thread: Pick<Thread, 'id'>): void {
    if (this.following.has(thread.id)) this.following.delete(thread.id)
    else this.following.add(thread.id)
  }
  private landedMoved(agent: string, was: string, path: string): void {
    const seen = this.landed.get(`${agent}\n${was}`)
    if (!seen) return
    this.landed.delete(`${agent}\n${was}`)
    this.landed.set(`${agent}\n${path}`, seen)
  }
  private follow(agent: string, path: string): void {
    const provider = providerOf(agent)
    const track = tracksOf(agent).get(path)
    const last = track?.ids.at(-1)
    const key = `${agent}\n${path}`
    const seen = this.landed.get(key)
    const at = last && track ? track.madeAt(last) : 0
    const landing = !!last && last !== seen?.id && at >= (seen?.at ?? 0)
    if (landing) this.landed.set(key, { id: last, at })
    if (!landing || !this.following.size || provider === null || path.startsWith('unsaved:')) return
    const thread = track?.threadOf(last) ?? answeringAt(provider, Date.now())
    const root = workspace.activeSpace?.root
    if (!thread || !this.following.has(thread) || !root || withinSpace(root, path) === null) return
    if (workspace.active?.path !== path) void workspace.open(path)
  }
  private marksOf(path: string): ReviewMark[] {
    const marks: ReviewMark[] = []
    for (const edit of this.edits()) {
      if (edit.path !== path) continue
      const fading = this.fading.has(edit.id)
      if ((this.kept.has(edit.id) || this.direct.has(edit.id)) && !fading) continue
      for (const spot of edit.spots) {
        marks.push({
          id: edit.id,
          from: spot.from,
          to: spot.to,
          removed: spot.removed,
          ...(fading ? { fading: true } : {}),
        })
      }
    }
    return marks
  }
  private marksOfDoc(doc: SharedDoc): ReviewMark[] {
    const note = workspace.documents.find((one) => one.live === doc)
    return note ? this.marksOf(keyOf(note)) : []
  }
  private pushMarks(): void {
    for (const note of workspace.documents) {
      const marks = this.marksOf(keyOf(note))
      if (!marks.length && !this.marked.has(note)) continue
      note.live.announce([setReviewMarks.of(marks)])
      if (marks.length) this.marked.add(note)
      else this.marked.delete(note)
    }
  }
  openRewind(thread: Thread, panel: ReviewPanel, turn: string | null = null): void {
    this.listing = null
    this.sheet = { thread, panel, turn }
  }
  closeRewind(): void {
    this.sheet = null
  }
  async rewind(thread: Thread, turn: string, choice: Choice, panel: ReviewPanel): Promise<void> {
    await alone(thread, panel, (signal) => this.back(thread, turn, choice, panel, signal))
    this.sheet = null
  }
  private async back(
    thread: Thread,
    turn: string,
    choice: Choice,
    panel: ReviewPanel,
    signal: AbortSignal,
  ): Promise<void> {
    const plan = this.plan(thread, turn)
    if (!plan) return
    this.forgetRedo()
    const redo: Redo = { thread: thread.id, taken: [], turns: null }
    if (choice === 'both' || choice === 'notes') {
      const { taken, short } = await this.stepsBack(thread, plan.steps)
      redo.taken = taken
      if (short) saidShort()
    }
    const place = thread.turns.findIndex((one) => one.id === turn)
    if (choice === 'both' || choice === 'conversation') {
      redo.turns = thread.turns.splice(place)
      const compaction = thread.compaction
      this.cut(thread, panel, plan.turn)
      if (compaction && !thread.compaction) redo.compaction = compaction
    } else if (choice === 'summarize-from') {
      const gone = thread.turns.slice(place)
      const summary = await summarized(thread, gone, signal)
      const outside = readOutside(gone) ? SUMMED_OUTSIDE : ''
      const told = toldTurn({ kind: 'notice', code: 'compacted', text: outside }, { kind: 'text', text: summary })
      thread.turns.splice(place, gone.length, told)
      this.cut(thread, panel, plan.turn)
    } else if (choice === 'summarize-to') {
      const summary = await summarized(thread, thread.turns.slice(0, place), signal)
      const marker = toldTurn({ kind: 'notice', code: 'compacted', text: '' })
      thread.turns.splice(place, 0, marker)
      thread.compaction = { upTo: marker.id, kind: 'summary', model: thread.model, summary }
      panel.touched(thread)
    }
    if (redo.taken.length || redo.turns) this.redo = redo
  }
  private cut(thread: Thread, panel: ReviewPanel, turn: Turn): void {
    forgetCutCompaction(thread)
    thread.updated = Date.now()
    void rewound(thread)
    panel.fill(thread, wordsOf(turn))
    panel.touched(thread)
  }
  private async stepsBack(thread: Thread, steps: readonly Step[]): Promise<{ taken: Taken[]; short: boolean }> {
    const taken: Taken[] = []
    let short = false
    for (const step of steps) {
      if (step.kind === 'edits') {
        const token = crypto.randomUUID()
        const went = await this.take(step.changes, token)
        short ||= went.short
        taken.push({
          kind: 'edits',
          token,
          agents: [...new Set(step.changes.map((one) => one.agent))],
        })
      } else if (step.kind === 'file') {
        const back = await this.filesBack(thread, [step.file])
        if (back.short) short = true
        else taken.push({ kind: 'file', file: step.file })
      } else {
        const gone = await this.unmake(thread, step.made)
        if (gone === 'stayed') short = true
        else if (gone) {
          this.filesDone.add(step.made.id)
          taken.push({ kind: 'made', id: step.made.id, ...gone })
        }
      }
    }
    return { taken, short }
  }
  private async unmake(thread: Thread, one: Made): Promise<{ path: string; words: string } | 'stayed' | null> {
    const space =
      (one.space ? spaceNamed(workspace.spaces, one.space) : undefined) ??
      workspace.spaces.find((each) => each.id === thread.space)
    if (!space) return 'stayed'
    const relative = notePath(one.path) ?? one.path
    const path = insideSpace(space.root, relative)
    const words = await workspace.noteText(path).catch(() => null)
    if (words !== null) await workspace.remove(path, false).catch(() => undefined)
    if ((await fileThere(path)) || !(await fileThere(space.root))) return 'stayed'
    if (words === null) return null
    markUnmade(path)
    return { path, words }
  }
  canRedo(thread: Pick<Thread, 'id'> | null): boolean {
    return !!thread && this.redo?.thread === thread.id
  }
  async putBack(thread: Thread, panel: ReviewPanel): Promise<void> {
    await alone(thread, panel, () => this.again(thread, panel))
  }
  private async again(thread: Thread, panel: ReviewPanel): Promise<void> {
    const redo = this.redo
    if (redo?.thread !== thread.id) return
    let short = false
    try {
      const left = [...redo.taken]
      for (let one = left.at(-1); one; one = left.at(-1)) {
        short = (await this.doAgain(one, thread)) || short
        left.pop()
        this.redo = { ...redo, taken: [...left] }
      }
      this.redo = null
      if (redo.turns) {
        thread.turns.push(...redo.turns)
        if (redo.compaction) thread.compaction = redo.compaction
        const [back] = redo.turns
        if (back) panel.unfill(thread, wordsOf(back))
        panel.touched(thread)
        await rewound(thread)
      }
      if (short) saidShort()
    } catch (error) {
      console.warn(`a Redo stopped: ${String(error)}`)
      saidShort()
    }
  }
  private async doAgain(one: Taken, thread: Thread): Promise<boolean> {
    if (one.kind === 'file') {
      await redoFile(one.file, thread)
      this.filesDone.delete(one.file.id)
      return false
    }
    if (one.kind === 'made') {
      if ((await workspace.noteText(one.path).catch(() => null)) !== null) return true
      if (!(await asked(() => writeIfAbsent(one.path, one.words)))) return true
      await workspace.fileCame(one.path, 'file', null)
      await workspace.loadTree()
      this.filesDone.delete(one.id)
      return false
    }
    let short = false
    for (const agent of one.agents) {
      for (const [path, track] of tracksOf(agent)) {
        if (!track.holds(one.token)) continue
        const back = await putBackIn({ id: agent, name: agent }, path, one.token).catch((error: unknown) => {
          console.warn(`no edits put back in ${path}: ${String(error)}`)
          return []
        })
        if (!back.length) short = true
      }
    }
    return short
  }
  private forgetRedo(): void {
    const redo = this.redo
    if (!redo) return
    this.redo = null
    for (const one of redo.taken) {
      if (one.kind !== 'edits') continue
      for (const agent of one.agents) {
        for (const track of tracksOf(agent).values()) track.forgetTaken(one.token)
      }
    }
  }
  async edit(thread: Thread, turn: string, text: string, panel: ReviewPanel): Promise<void> {
    const done = await alone(thread, panel, async () => {
      const plan = this.plan(thread, turn)
      if (!plan) return
      this.forgetRedo()
      const { short } = await this.stepsBack(thread, plan.steps)
      if (short) saidShort()
      if (!cutForEdit(thread, turn)) return
      forgetCutCompaction(thread)
      panel.touched(thread)
      await rewound(thread)
    }).catch((error: unknown) => {
      panel.fill(thread, text)
      throw error
    })
    if (done && !thread.turns.some((one) => one.id === turn)) panel.send(text, thread)
    else panel.fill(thread, text)
  }
}
async function alone(
  thread: Thread,
  panel: ReviewPanel,
  work: (signal: AbortSignal) => Promise<void>,
): Promise<boolean> {
  return (
    'end' ===
    (await panel.alone(thread, async (signal) => {
      if (!signal.aborted) await work(signal)
      return 'end'
    }))
  )
}
async function rewound(thread: Thread): Promise<void> {
  const { ai } = await untilLoaded(() => import('../../../ai-providers/src/api'))
  const provider = ai.provider(thread.provider)
  if (!provider) return
  const engine = await engineOf(provider.kind).catch(() => null)
  engine?.rewound?.(thread)
}
export function switchBranch(thread: Thread, turn: string, step: number): boolean {
  if (!switchTail(thread, turn, step)) return false
  void rewound(thread)
  return true
}
export const review = new Review()
