import { SvelteSet } from 'svelte/reactivity'
import { isCanvasTarget, isPagesTarget } from '@orden/markdown/links'
import { movedTo, nameOf, samePath, within } from '../../platform/src/api'
import type { DocumentStart, NoteDoc, Tab } from './documents.svelte'
import type { FileOp } from '../../file-ops/src/api'
import { TAB_KINDS } from '../../tab-kinds/src/api'

export class OpenDocuments {
  private readonly coming = new Map<{ path: string }, Promise<NoteDoc | null>>()
  private readonly building = new Set<NoteDoc>()
  private arrangements = 0
  private readonly drafted = new Map<string, NoteDoc>()
  private readonly glances = new SvelteSet<{ readonly note: NoteDoc }>()
  constructor(
    private readonly showing: () => readonly Tab[],
    private readonly begin: (start: DocumentStart) => NoteDoc,
    private readonly unwritten: () => readonly NoteDoc[] = () => [],
  ) {}
  get shown(): NoteDoc[] {
    return [...new Set([...this.showing(), ...this.glances].map((one) => one.note))]
  }
  get all(): NoteDoc[] {
    return [...new Set([...this.shown, ...this.unwritten()])]
  }
  private get living(): NoteDoc[] {
    return [...this.all, ...this.building]
  }
  get paths(): Set<string> {
    return new Set([
      ...[...this.coming.keys()].map((one) => one.path),
      ...this.living.flatMap((note) => note.path ?? []),
    ])
  }
  at(path: string): NoteDoc | null {
    return this.living.find((note) => samePath(note.path, path)) ?? null
  }
  withKey(key: string): NoteDoc | null {
    return this.living.find((note) => note.key === key) ?? null
  }
  async glance(
    path: string,
    read: () => Promise<NoteDoc | null>,
  ): Promise<{ note: NoteDoc; letGo: () => void } | null> {
    const made: { letGo?: () => void } = {}
    const note = await this.opening(path, async () => {
      const one = await read()
      if (one) made.letGo = this.hold(one)
      return one
    })
    return note && { note, letGo: made.letGo ?? this.hold(note) }
  }
  hold(note: NoteDoc): () => void {
    const one = { note }
    this.glances.add(one)
    return () => void this.glances.delete(one)
  }
  unhold(gone: (note: NoteDoc) => boolean) {
    for (const one of [...this.glances]) if (gone(one.note)) this.glances.delete(one)
  }
  glancedAt(note: NoteDoc): boolean {
    return [...this.glances].some((one) => one.note === note)
  }
  cameBack(share: string, note: NoteDoc) {
    if (this.arrangements) this.drafted.set(share, note)
  }
  cameBackAs(share: string): NoteDoc | null {
    return this.drafted.get(share) ?? null
  }
  make(start: DocumentStart): NoteDoc {
    const held = start.path === null ? null : this.at(start.path)
    if (held?.wants === start.kind && (held.waits === null || start.waits)) return held
    const note = this.begin(start)
    if (this.arrangements) this.building.add(note)
    if (held?.waits) this.show(note, held)
    return note
  }
  show(note: NoteDoc, was: NoteDoc) {
    for (const tab of this.showing()) if (tab.note === was) tab.note = note
    this.unhold((one) => one === was)
  }
  opening(path: string, run: () => Promise<NoteDoc | null>): Promise<NoteDoc | null> {
    const held = this.at(path)
    if (held) return Promise.resolve(held)
    for (const [one, coming] of this.coming) if (samePath(one.path, path)) return coming
    const asked = { path }
    const opening = this.ran(asked, run)
    this.coming.set(asked, opening)
    return opening
  }
  private async ran(asked: { path: string }, run: () => Promise<NoteDoc | null>): Promise<NoteDoc | null> {
    const { path } = asked
    try {
      const note = await run()
      if (note && asked.path !== path && note.path === path) this.moved(note, asked.path)
      return note
    } finally {
      this.coming.delete(asked)
    }
  }
  follow(op: FileOp, close: (id: string) => void) {
    if (op.op === 'created') return
    if (op.op === 'removed') {
      for (const tab of this.showing()) {
        if (tab.path !== null && within(op.path, tab.path) !== null) close(tab.id)
      }
      const gone = ({ path }: NoteDoc) => path !== null && within(op.path, path) !== null
      this.unhold(gone)
      const shown = this.shown
      for (const note of this.unwritten()) if (gone(note) && !shown.includes(note)) note.path = null
      return
    }
    for (const one of this.coming.keys()) one.path = movedTo(one.path, op.from, op.to) ?? one.path
    for (const note of this.living) {
      const to = note.path === null ? null : movedTo(note.path, op.from, op.to)
      if (to !== null) this.moved(note, to)
    }
    for (const tab of this.showing()) {
      const trail = tab.trail.map((one) => movedTo(one, op.from, op.to) ?? one)
      if (trail.some((one, at) => one !== tab.trail[at])) tab.trail = trail
    }
  }
  private moved(note: NoteDoc, to: string) {
    note.path = to
    note.name = nameOf(to)
    this.rekind(note)
  }
  private rekind(note: NoteDoc) {
    const path = note.path
    const kind = path === null ? null : isPagesTarget(path) ? 'pages' : isCanvasTarget(path) ? 'canvas' : null
    if (path === null || kind === null || kind === note.wants) return
    if (!TAB_KINDS[note.wants].plane) return
    this.show(this.make({ kind, path, name: note.name, text: note.latest, dirty: note.dirty, waits: note.waits }), note)
  }
  async arranging<T>(run: () => Promise<T>): Promise<T> {
    this.arrangements++
    try {
      return await run()
    } finally {
      if (--this.arrangements === 0) {
        this.building.clear()
        this.drafted.clear()
      }
    }
  }
}
interface Held {
  kind: string
  path: string | null
  note: object
}
export function secondWebTabs<T extends Held>(before: readonly T[], next: readonly T[]): [T, T][] {
  const web = next.filter((tab) => tab.kind === 'web' && tab.path !== null)
  if (web.length < 2) return []
  const staying = new Set(web)
  const kept = new Map<object, T>()
  const second: [T, T][] = []
  for (const tab of [...before.filter((one) => staying.has(one)), ...web]) {
    const first = kept.get(tab.note)
    if (!first) kept.set(tab.note, tab)
    else if (first !== tab && !second.some(([one]) => one === tab)) second.push([tab, first])
  }
  return second
}
