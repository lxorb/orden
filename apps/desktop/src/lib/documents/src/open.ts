import { SvelteSet } from 'svelte/reactivity'
import { isCanvasTarget, isPagesTarget } from '@orden/markdown/links'
import { movedTo, nameOf, samePath, within } from '../../platform/src/api'
import type { DocumentStart, NoteDoc, Tab } from './documents.svelte'
import type { FileOp } from '../../file-ops/src/api'
import { TAB_KINDS } from '../../tab-kinds/src/api'

interface Place {
  path: string | null
}
type Reading = (path: string) => Promise<() => NoteDoc | null>
export class OpenDocuments {
  private readonly coming = new Map<Place, Promise<NoteDoc | null>>()
  private readonly building = new Set<Tab>()
  private arrangements = 0
  private readonly drafted = new Map<string, NoteDoc>()
  private readonly glances = new SvelteSet<{ readonly note: NoteDoc }>()
  constructor(
    private readonly showing: () => readonly Tab[],
    private readonly begin: (start: DocumentStart) => NoteDoc,
    private readonly unwritten: () => readonly NoteDoc[] = () => [],
  ) {}
  private get tabs(): Tab[] {
    return [...this.showing(), ...this.building]
  }
  get shown(): NoteDoc[] {
    return [...new Set([...this.tabs, ...this.glances].map((one) => one.note))]
  }
  get all(): NoteDoc[] {
    return [...new Set([...this.shown, ...this.unwritten()])]
  }
  get paths(): Set<string> {
    return new Set([...this.coming.keys(), ...this.all].flatMap((one) => one.path ?? []))
  }
  at(path: string): NoteDoc | null {
    return this.all.find((note) => samePath(note.path, path)) ?? null
  }
  withKey(key: string): NoteDoc | null {
    return this.all.find((note) => note.key === key) ?? null
  }
  async glance(path: string, read: Reading): Promise<{ note: NoteDoc; letGo: () => void } | null> {
    const made: { letGo?: () => void } = {}
    const note = await this.opening(path, async (at) => {
      const land = await read(at)
      return () => {
        const one = land()
        if (one) made.letGo = this.hold(one)
        return one
      }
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
    for (const tab of this.building) if (gone(tab.note)) this.building.delete(tab)
  }
  glancedAt(note: NoteDoc): boolean {
    return [...this.glances].some((one) => one.note === note)
  }
  cameBack(share: string, note: NoteDoc) {
    if (this.arrangements) this.drafted.set(share, note)
  }
  cameBackAs(share: string): NoteDoc | null {
    const note = this.drafted.get(share)
    return note && this.all.includes(note) ? note : null
  }
  put(tab: Tab): Tab {
    this.building.add(tab)
    return tab
  }
  comesBack(note: NoteDoc): boolean {
    return [...this.building].some((tab) => tab.note === note)
  }
  still(tab: Tab | null): Tab | null {
    return tab && this.building.has(tab) ? tab : null
  }
  make(start: DocumentStart): NoteDoc {
    const held = start.path === null ? null : this.at(start.path)
    if (held?.wants === start.kind && (held.waits === null || start.waits)) return held
    const note = this.begin(start)
    if (held?.waits) this.show(note, held)
    return note
  }
  show(note: NoteDoc, was: NoteDoc) {
    for (const tab of this.tabs) if (tab.note === was) tab.note = note
    this.unhold((one) => one === was)
  }
  claim(path: string, run: (place: Place) => Promise<NoteDoc | null>): Promise<NoteDoc | null> {
    const held = this.at(path)
    if (held) return Promise.resolve(held)
    for (const [one, coming] of this.coming) if (one.path !== null && samePath(one.path, path)) return coming
    const place: Place = { path }
    const claimed = this.ran(place, run)
    this.coming.set(place, claimed)
    return claimed
  }
  private async ran(place: Place, run: (place: Place) => Promise<NoteDoc | null>): Promise<NoteDoc | null> {
    try {
      return await run(place)
    } finally {
      this.coming.delete(place)
    }
  }
  opening(path: string, read: Reading): Promise<NoteDoc | null> {
    return this.claim(path, async (place) => {
      while (place.path !== null) {
        const at = place.path
        const land = await read(at)
        if (place.path === at) return land()
      }
      return null
    })
  }
  follow(op: FileOp, close: (id: string) => void) {
    if (op.op === 'created') return
    if (op.op === 'removed') {
      const gone = ({ path }: Place) => path !== null && within(op.path, path) !== null
      for (const place of this.coming.keys()) if (gone(place)) place.path = null
      for (const tab of this.showing()) if (gone(tab)) close(tab.id)
      this.unhold(gone)
      for (const note of this.all) if (gone(note)) note.path = null
      return
    }
    for (const place of this.coming.keys())
      if (place.path !== null) place.path = movedTo(place.path, op.from, op.to) ?? place.path
    for (const note of this.all) {
      const to = note.path === null ? null : movedTo(note.path, op.from, op.to)
      if (to === null) continue
      note.path = to
      note.name = nameOf(to)
      this.rekind(note)
    }
    for (const tab of this.tabs) {
      const trail = tab.trail.map((one) => movedTo(one, op.from, op.to) ?? one)
      if (trail.some((one, at) => one !== tab.trail[at])) tab.trail = trail
    }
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
