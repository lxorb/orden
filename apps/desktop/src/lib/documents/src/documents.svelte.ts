import { type Cause, unixLines } from '@orden/contracts'
import { type FoldLines, SharedDoc } from '@orden/editor'
import type { Camera } from '../../camera/src/api'
import { identifier, draftName, newShare, type RootId, shownName, TITLE_CHARS, samePath } from '../../platform/src/api'
import { oneEdit } from '@orden/markdown/edits'
import { applied, type Edit, flatEdits } from '@orden/scan/search/replace'
import { type TabKind, TAB_KINDS } from '../../tab-kinds/src/api'

export const UNTITLED = 'Untitled'
export const opening = { source: false }
export type { TabKind }
export const holdsWords = (kind: TabKind): boolean => TAB_KINDS[kind].words
export function inEditorCount(before: string, edits: readonly Edit[]): { words: string; edits: Edit[] } {
  if (before.includes('\r') || !edits.some((one) => one.insert.includes('\r'))) {
    return flatEdits(before, edits)
  }
  const one = oneEdit(before, unixLines(applied(before, edits)))
  return { words: before, edits: one ? [one] : [] }
}
function leadsTo(from: string, changes: readonly Edit[], text: string): boolean {
  let at = 0
  let to = 0
  for (const one of changes) {
    const kept = one.from - at
    if (kept < 0 || from.slice(at, one.from) !== text.slice(to, to + kept)) return false
    if (!text.startsWith(one.insert, to + kept)) return false
    at = one.to
    to += kept + one.insert.length
  }
  return from.slice(at) === text.slice(to)
}
export type Unsent = { read: string } | { update: string; kept: string }
export interface Lent {
  id: string
  to: string
}
export interface DocumentStart {
  kind: TabKind
  path: string | null
  name: string
  text: string
  dirty: boolean
  lent?: Lent | null | undefined
  unsent?: Unsent | undefined
  home?: string | null
  of?: string | null | undefined
  waits?: Waits | null
  seenIn?: RootId | null | undefined
}
export type Waits = 'sync' | 'folder'
export class NoteDoc {
  readonly key = identifier()
  share = newShare()
  readonly shares = [this.share]
  readonly kind: TabKind
  private at = $state<string | null>(null)
  private seenIn: RootId | null = null
  private seeing: Promise<void> = Promise.resolve()
  private see() {
    this.seeing = this.look(this).then((now) => {
      if (now !== null) this.seenIn = now
    })
  }
  async lastSeenIn(): Promise<RootId | null> {
    await this.seeing
    return this.seenIn
  }
  get seenSoFar(): { seenIn?: RootId } {
    return this.seenIn === null ? {} : { seenIn: this.seenIn }
  }
  get path(): string | null {
    return this.at
  }
  set path(to: string | null) {
    this.at = to
    if (to === null) this.seenIn = this.led = null
    else this.see()
  }
  private led: { by: Cause | null; at: number } | null = null
  ledBy(by: Cause | null) {
    this.led = { by, at: this.revision }
  }
  name = $state('')
  reads = $state(false)
  lent = $state.raw<Lent | null>(null)
  get shared(): string | null {
    return this.lent?.id ?? null
  }
  unsent: () => Unsent
  readonly live: SharedDoc
  private words = $state('')
  private said: { readonly at: number; readonly of: SharedDoc['text']; readonly words: string }
  revision = $state(0)
  private landed = $state<number | null>(null)
  private own = false
  private takingIn = false
  restoredAt: number | null = null
  private quiet = false
  home = $state<string | null>(null)
  of = $state<string | null>(null)
  private before: string | null
  get onDisk(): string | null {
    return this.knownOnDisk
  }
  set onDisk(to: string | null) {
    this.knownOnDisk = to === null ? null : unixLines(to)
  }
  private knownOnDisk: string | null = null
  goingDown: readonly string[] = []
  wentDown(text: string): boolean {
    const at = this.goingDown.indexOf(text)
    if (at < 0) return false
    this.goingDown = this.goingDown.filter((one, place) => one !== text && (place > at || text === this.onDisk))
    this.onDisk = text
    return true
  }
  readonly waits: Waits | null
  readonly wants: TabKind
  constructor(
    start: DocumentStart,
    private readonly changed: (doc: NoteDoc) => void,
    private readonly look: (doc: NoteDoc) => Promise<RootId | null> = () => Promise.resolve(null),
  ) {
    this.waits = start.waits ?? null
    this.wants = start.kind
    this.kind = this.waits === null ? start.kind : 'waiting'
    this.lent = start.lent ?? null
    this.home = start.home ?? null
    this.of = start.of ?? null
    this.path = start.path
    this.seenIn = start.seenIn ?? null
    this.name = start.name
    this.landed = start.dirty ? null : 0
    this.own = start.dirty
    this.live = new SharedDoc(start.text)
    this.said = { at: 0, of: this.live.text, words: unixLines(start.text) }
    this.show()
    const unsent = start.unsent ?? { read: this.text }
    this.unsent = () => unsent
    this.before = start.path !== null && !start.dirty && this.waits === null ? start.text : null
    this.onDisk = this.before === null ? null : this.text
    this.retitle()
    this.live.onChange = (_doc, arrived) => {
      this.revision++
      this.retitle()
      this.heard(arrived === true)
      if (!this.quiet) changed(this)
    }
  }
  get dirty(): boolean {
    return this.waits === null && (this.ahead !== null || this.revision !== this.landed)
  }
  landedAt(revision: number): Cause | null | undefined {
    const led = this.led && this.led.at <= revision ? this.led : null
    if (led) this.led = null
    this.landed = revision
    if (this.landed === this.revision) {
      this.own = false
      this.of = null
    }
    return led?.by === null && led.at !== revision ? undefined : led?.by
  }
  unlanded() {
    this.landed = null
  }
  letGo() {
    this.landedAt(this.revision)
  }
  private heard(arrived: boolean) {
    if (!this.takingIn && !(arrived && !this.quiet)) this.own = true
  }
  get holdsOwn(): boolean {
    return this.own || this.ahead !== null
  }
  arrivedOnly(content: string): boolean {
    return !this.holdsOwn && content === this.text
  }
  get text(): string {
    const [at, of] = [this.revision, this.live.text]
    if (this.said.at !== at || this.said.of !== of) this.said = { at, of, words: of.toString() }
    return this.said.words
  }
  pasted = $state(false)
  private get unnamed(): boolean {
    return this.path === null && this.name === UNTITLED
  }
  private firstWords = $state<string | null>(null)
  private get titleWords(): string | null {
    return this.kind === 'note' ? this.firstWords : null
  }
  readonly shown = $derived(this.unnamed ? (this.titleWords ?? 'Untitled') : shownName(this.name))
  get blank(): boolean {
    const text = this.live.text
    if (text.length > TITLE_CHARS) return false
    return text.sliceString(0, TITLE_CHARS).trim().length === 0
  }
  get firstVersion(): string | null {
    return this.before
  }
  private retitle() {
    if (!this.unnamed) return
    this.firstWords = draftName(this.live.text.sliceString(0, TITLE_CHARS).split('\n'))
  }
  get drawn(): string {
    return this.words
  }
  private show() {
    this.words = this.text
  }
  private ahead = $state.raw<(() => void) | null>(null)
  wentAhead(print: () => void) {
    this.ahead = print
    this.changed(this)
  }
  draw() {
    if (this.ahead) this.quietly(this.ahead)
    this.ahead = null
    this.show()
  }
  private quietly(change: () => void) {
    this.quiet = true
    try {
      change()
    } finally {
      this.quiet = false
    }
  }
  replace(
    written: string,
    edit = true,
    changed?: { from: string; changes: readonly { from: number; to: number; insert: string }[] },
  ) {
    const text = unixLines(written)
    const known = this.text === changed?.from && leadsTo(changed.from, changed.changes, text)
    const put = () => {
      if (!this.live.replace(text, edit, known ? changed.changes : undefined)) return
      this.said = { at: this.revision, of: this.live.text, words: text }
    }
    if (edit) put()
    else this.quietly(put)
    this.show()
    if (edit) return
    this.onDisk = text
    this.landedAt(this.revision)
    if (this.before !== null) this.before = written
  }
  readFromDisk(text: string) {
    this.replace(text, false)
  }
  edited(
    changes: readonly { from: number; to: number; insert: string }[],
    text: string,
    wrote?: string,
    undoable = true,
  ) {
    const from = text.includes('\r') ? this.asFile() : this.text
    this.applyLive(inEditorCount(from, changes).edits, text, wrote, undoable)
  }
  private asFile(): string {
    return this.before?.includes('\r') && unixLines(this.before) === this.text ? this.before : this.text
  }
  private applyLive(changes: readonly Edit[], text: string, wrote: string | undefined, undoable: boolean) {
    this.quietly(() => this.live.replace(text, undoable, changes))
    this.show()
    if (this.before !== null) this.before = text
    if (wrote === undefined) return
    this.onDisk = wrote
    if (this.text === this.onDisk) this.landedAt(this.revision)
  }
  took(change: { from: number; to: number; insert: string } | null) {
    if (change) this.takeIn(() => this.live.arrived([change]))
  }
  tookWhole(to: string) {
    this.takeIn(() => this.live.replace(to, false))
  }
  private takeIn(change: () => void) {
    this.takingIn = true
    try {
      this.quietly(change)
    } finally {
      this.takingIn = false
    }
    this.show()
  }
  written(path: string, name: string, revision: number): Cause | null | undefined {
    this.before = null
    if (!samePath(this.path, path)) return undefined
    this.name = name
    const cause = this.landedAt(revision)
    if (this.seenIn === null) this.see()
    return cause
  }
}
export class Tab {
  readonly id = identifier()
  note: NoteDoc
  paneId = $state('')
  cursor = $state<number | undefined>(undefined)
  scroll = $state<number | undefined>(undefined)
  anchor = $state<number | undefined>(undefined)
  spot: { readonly line: number; readonly lift: number } | undefined = undefined
  line = $state<number | undefined>(undefined)
  folds = $state.raw<readonly FoldLines[] | undefined>(undefined)
  trail = $state<readonly string[]>([])
  at = $state(0)
  going: { readonly to: number; readonly path: string } | null = null
  get canGoBack(): boolean {
    return this.at > 0
  }
  get canGoForward(): boolean {
    return this.at < this.trail.length - 1
  }
  essential = $state<string | null>(null)
  reading = $state(false)
  source = $state(opening.source)
  camera = $state.raw<Camera | undefined>(undefined)
  zoomChosen = false
  cameraHeight = 0
  address = $state<string | undefined>(undefined)
  apart = $state<string | null>(null)
  behind = $state<string | null>(null)
  inPrivate = false
  page = $state<number | undefined>(undefined)
  zoom = $state<number | undefined>(undefined)
  running = $state.raw<{
    name: string | null
    program: string | null
    host: string | null
    colour: string | null
  } | null>(null)
  unloaded = $state(false)
  naming = $state(false)
  constructor(note: NoteDoc, paneId: string) {
    this.note = $state(note)
    this.paneId = paneId
  }
  get kind(): TabKind {
    return this.note.kind
  }
  get path(): string | null {
    return this.note.path
  }
  set path(to: string | null) {
    this.note.path = to
  }
  get name(): string {
    return this.note.name
  }
  set name(to: string) {
    this.note.name = to
  }
  get nowhere(): boolean {
    return this.kind === 'web' && this.path === null && !this.address
  }
  get shown(): string {
    if (this.nowhere) return 'New tab'
    return this.running?.name ?? this.note.shown
  }
  get doc(): string {
    return this.note.text
  }
  get drawn(): string {
    return this.note.drawn
  }
  get dirty(): boolean {
    return this.note.dirty
  }
  get coming(): boolean {
    return this.note.waits !== null
  }
}
