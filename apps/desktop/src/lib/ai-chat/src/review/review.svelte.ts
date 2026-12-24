import { unawaited, untilLoaded } from '@orden/contracts'
import { SvelteSet } from 'svelte/reactivity'
import { carryIntoEditors, type SharedDoc, StateEffect } from '@orden/editor'
import { type ReviewMark, reviewMarks, setReviewActions, setReviewMarks, setReviewSource } from '@orden/editor/review'
import { onTracks, putBackIn, trackedAgents, tracksAside, tracksOf, undoSomeIn } from '../../../agent-docs/src/late'
import { busy } from '../../../ui-kit/src/api'
import { withinSpace, dur, onceAFrame } from '../../../platform/src/api'
import { workspace } from '../../../workspace/src/api'
import { type NoteDoc } from '../../../documents/src/api'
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
  inNotes,
  type NoteChanges,
  providerOf,
  providersOf,
  type Reviewed,
  reviewedAt,
  reviewedTurns,
} from './changes'
import { redoFile, undoFile } from './file-ops'
import { type FileChange, fileChangesOf, type FileStep } from './files'
import { type Choice, planFor, type Plan, type Step } from './plan'
import { summarized } from './summary'
import { engineOf } from '../store/setup'

export interface ReviewPanel {
  send(text: string, thread: Thread): void
  alone(thread: Thread, work: (signal: AbortSignal) => Promise<'end'>): Promise<unknown>
  fill(thread: Thread, text: string): void
  unfill(thread: Thread, text: string): void
  touched(thread: Thread): void
}
type Taken = { kind: 'edits'; token: string; agents: string[] } | FileStep
interface Redo {
  thread: string
  taken: Taken[]
  turns: Turn[] | null
  compaction?: Thread['compaction']
}
class Went {
  more = 0
  short = false
}
function saidShort({ short }: Pick<Went, 'short'>): void {
  if (short) busy.failed('Part of this could not be undone')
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
  private marked = new WeakSet<NoteDoc>()
  private readonly draw = onceAFrame(() => this.pushMarks())
  private saidTimer: ReturnType<typeof setTimeout> | undefined
  constructor() {
    onTracks((agent, path, was) => {
      const by = this.judge(agent, path)
      this.version++
      this.draw()
      if (by && was === undefined) this.follow(by, path)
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
  async undo(changes: readonly Edit[]): Promise<void> {
    const went = new Went()
    await this.take(changes, went)
    this.told(went)
  }
  private told({ more, short }: Went): void {
    if (more) this.say(more === 1 ? 'and 1 after it' : `and ${more} after it`)
    saidShort({ short })
  }
  private async take(changes: readonly Edit[], went: Went, token?: string): Promise<void> {
    const where = changes.map((change) => {
      const now = [...tracksOf(change.agent)].find(([, track]) => track.ids.includes(change.id))
      return { ...change, path: now?.[0] ?? change.path }
    })
    for (const { agent, path, changes: group } of inNotes(where)) {
      const asked = new Set(group.map((one) => one.id))
      const gone = await undoSomeIn({ id: agent, name: agent }, path, asked, token).catch(
        (error: unknown): string[] => {
          console.warn(`no edits taken back in ${path}: ${String(error)}`)
          return []
        },
      )
      went.more += gone.filter((id) => !asked.has(id)).length
      went.short ||= [...asked].some((id) => !gone.includes(id))
    }
  }
  async undoAll(thread: Reviewed & Thread, files: readonly FileChange[]): Promise<void> {
    const went = new Went()
    await this.filesBack(thread, files, went)
    await this.take(this.shown(thread), went)
    this.told(went)
  }
  async undoFiles(thread: Thread, files: readonly FileChange[]): Promise<void> {
    const went = new Went()
    await this.filesBack(thread, files, went)
    saidShort(went)
  }
  keepAll(thread: Reviewed, files: readonly FileChange[]): void {
    this.keep(this.shown(thread, true))
    this.keepFiles(files)
  }
  keepFiles(files: readonly FileChange[]): void {
    for (const one of files) this.filesDone.add(one.id)
  }
  private async filesBack(thread: Thread, files: readonly FileStep[], went: Went): Promise<FileStep[]> {
    const gone: FileStep[] = []
    for (const one of [...files].reverse()) {
      const back = await undoFile(one, thread)
      if (back === false) went.short = true
      if (!back) continue
      this.filesDone.add(one.id)
      gone.push(one)
    }
    return gone
  }
  private judge(agent: string, path: string): string | null {
    const provider = providerOf(agent)
    const track = tracksOf(agent).get(path)
    if (!track || provider === null) return null
    let by: string | null = null
    for (const id of track.ids) {
      const known = this.judged.has(id)
      this.judged.add(id)
      const at = track.madeAt(id)
      by = known ? null : (track.threadOf(id) ?? answeringAt(provider, at))
      const thread = by && heldThread(by)
      if (thread && !reviewedAt(thread, at)) this.direct.add(id)
    }
    return by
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
  private follow(thread: string, path: string): void {
    const root = workspace.activeSpace?.root
    if (!this.following.has(thread) || path.startsWith('unsaved:') || !root || withinSpace(root, path) === null) return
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
    if (choice === 'both' || choice === 'notes') redo.taken = await this.stepsBack(thread, plan.steps)
    const place = thread.turns.findIndex((one) => one.id === turn)
    if (choice === 'both' || choice === 'conversation') {
      redo.turns = thread.turns.splice(place)
      const { compaction } = thread
      panel.fill(thread, wordsOf(plan.turn))
      unawaited(this.cut(thread, panel))
      if (compaction && !thread.compaction) redo.compaction = compaction
    } else if (choice === 'summarize-from') {
      const gone = thread.turns.slice(place)
      const summary = await summarized(thread, gone, signal)
      const outside = readOutside(gone) ? SUMMED_OUTSIDE : ''
      const told = toldTurn({ kind: 'notice', code: 'compacted', text: outside }, { kind: 'text', text: summary })
      thread.turns.splice(place, gone.length, told)
      panel.fill(thread, wordsOf(plan.turn))
      unawaited(this.cut(thread, panel))
    } else if (choice === 'summarize-to') {
      const summary = await summarized(thread, thread.turns.slice(0, place), signal)
      const marker = toldTurn({ kind: 'notice', code: 'compacted', text: '' })
      thread.turns.splice(place, 0, marker)
      thread.compaction = { upTo: marker.id, kind: 'summary', model: thread.model, summary }
      panel.touched(thread)
    }
    if (redo.taken.length || redo.turns) this.redo = redo
  }
  private cut(thread: Thread, panel: ReviewPanel): Promise<void> {
    forgetCutCompaction(thread)
    thread.updated = Date.now()
    panel.touched(thread)
    return rewound(thread)
  }
  private async stepsBack(thread: Thread, steps: readonly Step[]): Promise<Taken[]> {
    const taken: Taken[] = []
    const went = new Went()
    for (const step of steps) {
      if (step.kind === 'edits') {
        const token = crypto.randomUUID()
        await this.take(step.changes, went, token)
        taken.push({ kind: 'edits', token, agents: [...new Set(step.changes.map((one) => one.agent))] })
      } else taken.push(...(await this.filesBack(thread, [step], went)))
    }
    saidShort(went)
    return taken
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
    const went = new Went()
    try {
      const left = [...redo.taken]
      for (let one = left.at(-1); one; one = left.at(-1)) {
        if (!(await this.doAgain(one, thread))) went.short = true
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
      saidShort(went)
    } catch (error) {
      console.warn(`a Redo stopped: ${String(error)}`)
      saidShort({ short: true })
    }
  }
  private async doAgain(one: Taken, thread: Thread): Promise<boolean> {
    if (one.kind !== 'edits') {
      const back = await redoFile(one, thread)
      if (back) this.filesDone.delete(one.id)
      return back
    }
    let whole = true
    for (const agent of one.agents) {
      for (const [path, track] of tracksOf(agent)) {
        if (!track.holds(one.token)) continue
        const back = await putBackIn({ id: agent, name: agent }, path, one.token).catch((error: unknown) => {
          console.warn(`no edits put back in ${path}: ${String(error)}`)
          return []
        })
        whole &&= back.length > 0
      }
    }
    return whole
  }
  private forgetRedo(): void {
    const redo = this.redo
    if (!redo) return
    this.redo = null
    for (const one of redo.taken)
      if (one.kind === 'edits')
        for (const agent of one.agents) for (const track of tracksOf(agent).values()) track.forgetTaken(one.token)
  }
  async edit(thread: Thread, turn: string, text: string, panel: ReviewPanel): Promise<void> {
    const done = await alone(thread, panel, async () => {
      const plan = this.plan(thread, turn)
      if (!plan) return
      this.forgetRedo()
      await this.stepsBack(thread, plan.steps)
      if (cutForEdit(thread, turn)) await this.cut(thread, panel)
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
