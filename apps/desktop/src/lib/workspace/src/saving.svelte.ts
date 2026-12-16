import { flushHeldEdits, type Saved } from '@orden/contracts'
import { flushTableEdits } from '@orden/editor'
import { freePath } from '@orden/markdown/paths'
import {
  SAVE_AT_MOST,
  SAVE_DELAY,
  saveRetryDelay,
  log,
  onDisk,
  movedTo,
  nameOf,
  samePath,
  within,
  invoke,
  joinPath,
  afterQuiet,
} from '../../platform/src/api'
import { links } from '../../link-index/src/api'
import { owesLast, surfacesToWords, writeOwed } from '../../parting/src/api'
import { downFor, holdsWords, type NoteDoc, type Tab, isDraft, refusedSave, writer } from '../../documents/src/api'
import type { FileOp } from '../../file-ops/src/api'
import type { Status } from '../../sync-store/src/api'

const REFUSALS_TOLD = 3
const DEFERRED: Saved = { kind: 'deferred' }
interface Writing {
  owed: boolean
  tail: Promise<void> | null
  air: { count: number; done: Promise<unknown>; late: boolean } | null
}
export interface Writes {
  readonly tabs: Tab[]
  readonly documents: NoteDoc[]
  readonly active: Tab | null
  readonly previewTabId: string | null
  keep(id: string): void
  scheduleSession(): void
  persist(): void
  wroteAll(path: string, key: string, words: string): void
  loadTree(): Promise<void>
  nameTaken(folder: string): (name: string) => boolean
  born(path: string): void
  touched(path: string): void
  fileCame(path: string, kind: 'file' | 'folder', key?: string): Promise<void>
  keepPaper(note: NoteDoc, path: string): Promise<void>
}
export const IN_THE_AIR_AT_MOST = 10_000
export class Saving {
  private readonly soon = afterQuiet(() => void this.saveWaiting(), SAVE_DELAY, SAVE_AT_MOST)
  private failures = 0
  private said: { error: string; was: Status } | null = null
  private readonly retry = afterQuiet(
    () => void this.saveWaiting(),
    () => saveRetryDelay(this.failures),
  )
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- nothing renders from it
  private readonly notes = new Map<NoteDoc, Writing>()
  private readonly deleted = new WeakSet<NoteDoc>()
  private readonly syncMoving = new WeakMap<NoteDoc, Promise<void>>()
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- nothing renders from it
  private readonly running = new Set<Promise<void>>()
  private readonly making = new WeakSet<NoteDoc>()
  constructor(private readonly ws: Writes) {
    owesLast(() => this.part())
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('blur', () => this.hurry())
      window.addEventListener('pagehide', () => this.part())
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') this.hurry()
      })
    }
  }
  private part() {
    this.ws.persist()
    this.hurry()
  }
  edited(note: NoteDoc) {
    const preview = this.ws.tabs.find((tab) => tab.id === this.ws.previewTabId)
    if (preview?.note === note) this.ws.keep(preview.id)
    this.owed(note)
    this.ws.scheduleSession()
  }
  owed(note: NoteDoc) {
    if (note.shared !== null || note.reads || !holdsWords(note.kind) || isDraft(note)) return
    this.keep(note, { owed: true })
    this.soon()
  }
  private keep(note: NoteDoc, change: Partial<Writing>) {
    const writing: Writing = { owed: false, tail: null, air: null, ...this.notes.get(note), ...change }
    if (writing.owed || writing.tail || writing.air) this.notes.set(note, writing)
    else this.notes.delete(note)
  }
  private get owing(): NoteDoc[] {
    return [...this.notes].flatMap(([note, writing]) => (writing.owed ? [note] : []))
  }
  flush() {
    for (const note of this.ws.documents) note.flush()
  }
  wordsNow() {
    flushTableEdits()
    flushHeldEdits()
    surfacesToWords()
    this.flush()
  }
  replace(text: string, target?: Tab) {
    const note = (target ?? this.ws.active)?.note
    note?.replace(text)
  }
  restoreVersion(text: string, target?: Tab) {
    const note = (target ?? this.ws.active)?.note
    if (!note) return
    note.replace(text)
    note.restoredAt = note.revision
  }
  hurry() {
    if (!this.owing.length) return
    this.soon.cancel()
    void this.saveWaiting()
  }
  closed(note: NoteDoc) {
    if (this.ws.tabs.some((tab) => tab.note === note)) return
    this.hurry()
  }
  async writeNow(): Promise<void> {
    flushTableEdits()
    flushHeldEdits()
    writeOwed()
    const tab = this.ws.active
    if (tab) this.ws.keep(tab.id)
    await this.settled()
    const path = tab?.path ?? null
    if (tab && path !== null && holdsWords(tab.kind) && !tab.note.dirty) {
      await invoke('snapshot_note', { path, content: tab.note.text }).catch(() => undefined)
    }
  }
  get writing(): boolean {
    return this.notes.size > 0 || this.running.size > 0
  }
  async settled(): Promise<void> {
    for (let round = 0; round < 4; round++) {
      if (this.owing.length) await this.saveWaiting()
      const work = [...this.running, ...[...this.notes.values()].flatMap((one) => one.air?.done ?? [])]
      if (!work.length) return
      await Promise.all(work)
    }
  }
  private async saveWaiting() {
    const notes = this.owing
    for (const note of notes) this.keep(note, { owed: false })
    const refused: NoteDoc[] = []
    const unread: NoteDoc[] = []
    await Promise.all(
      notes.map((note) =>
        this.write(note).catch((error: unknown) => {
          if (refusedSave(note.path, error)) return
          refused.push(note)
          this.keep(note, { owed: true })
          if (error instanceof Error && error.name === 'WillNotRead') unread.push(note)
          log('error', `save: ${note.path ?? 'a draft'} - ${String(error)}`)
        }),
      ),
    )
    this.failures = refused.length ? this.failures + 1 : 0
    if (!refused.length) {
      if (this.said) await this.untell()
      return
    }
    this.retry()
    if (this.failures === REFUSALS_TOLD) await this.tell(refused, unread)
  }
  private async tell(refused: readonly NoteDoc[], unread: readonly NoteDoc[]) {
    const first = refused[0]
    if (!first) return
    const { sync } = await import('../../sync-store/src/api')
    const error = unread.includes(first)
      ? `${first.shown} could not be written: its file can’t be read. It may be over 64 MB or not UTF-8 text.`
      : `${first.shown} could not be written.`
    this.said = { error, was: sync.status === 'error' ? 'off' : sync.status }
    sync.status = 'error'
    sync.lastError = error
  }
  private async untell() {
    const said = this.said
    this.said = null
    if (!said) return
    const { sync } = await import('../../sync-store/src/api')
    if (sync.status !== 'error' || sync.lastError !== said.error) return
    sync.status = said.was
    sync.lastError = null
  }
  holding(notes: readonly NoteDoc[], run: () => Promise<void>): Promise<void> {
    const mine = Promise.all(notes.map((one) => this.notes.get(one)?.tail ?? Promise.resolve())).then(run)
    const tail = mine.catch(() => undefined)
    for (const one of notes) this.keep(one, { tail })
    void tail.then(() => {
      for (const one of notes) if (this.notes.get(one)?.tail === tail) this.keep(one, { tail: null })
    })
    this.track(mine)
    return mine
  }
  async settledUnder(paths: readonly string[]): Promise<void> {
    const notes = paths.flatMap((one) => this.under(one))
    for (const one of notes) {
      if (!this.notes.get(one)?.owed) continue
      this.keep(one, { owed: false })
      void this.write(one).catch((error: unknown) => {
        if (refusedSave(one.path, error)) return
        this.keep(one, { owed: true })
        log('error', `save: ${one.path ?? 'a draft'} - ${String(error)}`)
      })
    }
    await Promise.all(notes.map((one) => this.notes.get(one)?.tail ?? Promise.resolve()))
  }
  holdingUnder(from: string, run: () => Promise<void>): Promise<void> {
    return this.holding(this.under(from), run)
  }
  private under(from: string): NoteDoc[] {
    return [...this.ws.documents, ...this.notes.keys()].filter(
      (one, at, all) => all.indexOf(one) === at && one.path !== null && within(from, one.path) !== null,
    )
  }
  follow(op: FileOp) {
    if (op.op === 'removed') {
      for (const note of [...this.notes.keys(), ...this.ws.documents]) {
        if (note.path !== null && within(op.path, note.path) !== null) this.deleted.add(note)
      }
      return
    }
    if (op.op !== 'moved') return
    for (const note of this.notes.keys()) {
      if (note.path === null || this.ws.documents.includes(note)) continue
      const to = movedTo(note.path, op.from, op.to)
      if (to === null) continue
      note.path = to
      note.name = nameOf(to)
    }
  }
  async holdingWrites<T>(from: string, run: () => Promise<T>, stalled: () => Promise<T>): Promise<T> {
    const notes = this.under(from)
    let letGo: () => void = () => undefined
    const moving = new Promise<void>((go) => {
      letGo = () => go()
    })
    for (const one of notes) this.syncMoving.set(one, moving)
    try {
      if (await this.landed(notes)) return await run()
      log('warn', `save: a write under ${from} has not answered, so sync does not move it yet`)
      return await stalled()
    } finally {
      for (const one of notes) if (this.syncMoving.get(one) === moving) this.syncMoving.delete(one)
      letGo()
    }
  }
  private async landed(notes: readonly NoteDoc[]): Promise<boolean> {
    const air = notes.flatMap((one) => this.notes.get(one)?.air ?? [])
    if (!air.length) return true
    if (air.some((one) => one.late)) return false
    let timer: ReturnType<typeof setTimeout> | undefined
    const late = new Promise<boolean>((go) => {
      timer = setTimeout(() => go(false), IN_THE_AIR_AT_MOST)
    })
    const inTime = await Promise.race([Promise.all(air.map((one) => one.done)).then(() => true), late])
    clearTimeout(timer)
    if (inTime) return true
    for (const one of air) {
      one.late = true
      void one.done.then(() => (one.late = false))
    }
    return false
  }
  write(note: NoteDoc): Promise<void> {
    return this.holding([note], async () => {
      await this.writeOne(note)
    })
  }
  async now(note: NoteDoc, path: string, first: () => Promise<unknown> = () => Promise.resolve()): Promise<Saved> {
    try {
      await first()
      if (samePath(note.path, path)) return await this.writeOne(note)
    } catch (error) {
      if (refusedSave(path, error)) return { kind: 'refused', why: String(error) }
      log('error', `save: ${path} - ${String(error)}`)
    }
    this.owed(note)
    return DEFERRED
  }
  private track(work: Promise<void>) {
    const done = work.catch(() => undefined)
    this.running.add(done)
    void done.then(() => this.running.delete(done))
  }
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- nothing renders from it
  private readonly claimed = new Set<string>()
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- nothing renders from it
  private readonly claimHeld = new Map<string, () => void>()
  private isClaimed(path: string): boolean {
    return [...this.claimed].some((one) => samePath(one, path))
  }
  async place(note: NoteDoc, folder: string, file: string): Promise<string | null> {
    if (note.path !== null) return null
    const { canWriteAt } = await import('../../sharing/src/api')
    if (!canWriteAt(folder)) return null
    const path = await this.claim(note, folder, file)
    if (path === null) return null
    if (note.kind === 'pages') await this.ws.keepPaper(note, path)
    note.name = nameOf(path)
    note.dirty = true
    this.making.add(note)
    this.keep(note, { owed: true })
    this.ws.born(path)
    this.soon.cancel()
    try {
      await this.saveWaiting()
    } finally {
      this.claimed.delete(path)
      this.claimHeld.get(path)?.()
      this.claimHeld.delete(path)
    }
    return this.notes.get(note)?.owed ? null : path
  }
  private async claim(note: NoteDoc, folder: string, file: string): Promise<string | null> {
    const { pairOf } = await import('@orden/markdown/pages')
    const { holdIfFree } = await import('../../platform/src/api')
    const found: string[] = []
    for (;;) {
      const listed = this.ws.nameTaken(folder)
      const name = freePath(
        file,
        (candidate) => found.includes(candidate) || this.isClaimed(joinPath(folder, candidate)) || listed(candidate),
      )
      const path = joinPath(folder, name)
      const release = await holdIfFree(`orden:claim:${path}`)
      if (release === null) {
        found.push(name)
        continue
      }
      const other = pairOf(name)
      const taken = (await onDisk(path)) || (other !== null && (await onDisk(joinPath(folder, other))))
      if (note.path !== null) {
        release()
        return null
      }
      if (taken) found.push(name)
      else if (!this.isClaimed(path) && !this.ws.nameTaken(folder)(name)) {
        note.path = path
        note.onDisk = null
        this.claimed.add(path)
        this.claimHeld.set(path, release)
        return path
      }
      release()
    }
  }
  private gone(note: NoteDoc): boolean {
    return this.deleted.has(note) && !this.ws.tabs.some((tab) => tab.note === note)
  }
  get worthKeeping(): { key: string; path: string; text: string; revision: number }[] {
    this.flush()
    const out: { key: string; path: string; text: string; revision: number }[] = []
    for (const note of this.ws.documents) {
      const path = note.path
      if (path === null || !holdsWords(note.kind)) continue
      out.push({ key: note.key, path, text: note.text, revision: note.revision })
    }
    return out
  }
  private async writeOne(note: NoteDoc): Promise<Saved> {
    note.flush()
    let path = note.path
    if (path === null || !holdsWords(note.kind)) return this.went(note, 'it has no file of words')
    if (this.gone(note)) return this.went(note, 'its file went')
    const holding = note.arrivals
    const making = this.making.has(note)
    const content = note.text
    const before = note.firstVersion()
    if (before?.trim() && before !== content) {
      await invoke('snapshot_note', { path, content: before }).catch(() => undefined)
    }
    const across = await writer()
    for (let move = this.syncMoving.get(note); move; move = this.syncMoving.get(note)) await move
    if (note.arrivals !== holding) {
      console.warn(`orden: a write of ${path} was refused - those words are another note’s now`)
      return this.went(note, 'those words are another note’s now')
    }
    if (note.path !== null) path = note.path
    const landing = across.writing(note, path, downFor(note, path))
    const mine = landing.catch(() => undefined)
    const air = this.notes.get(note)?.air ?? { count: 0, done: mine, late: false }
    air.count += 1
    air.done = Promise.all([air.done, mine])
    this.keep(note, { air })
    void mine.then(() => {
      if (--air.count === 0) this.keep(note, { air: null })
    })
    const landed = await landing
    if (landed === null) return note.path === null ? this.went(note, 'its file went') : DEFERRED
    note.written(path, nameOf(path), landed.revision)
    await this.wrote(note, path, landed.words, making).catch((error: unknown) => {
      log('error', `save: after ${path} was written - ${String(error)}`)
    })
    return { kind: 'written', words: landed.words }
  }
  private went(note: NoteDoc, why: string): Saved {
    this.making.delete(note)
    return { kind: 'gone', why }
  }
  private async wrote(note: NoteDoc, path: string, content: string, making: boolean) {
    if (!note.dirty) this.ws.wroteAll(path, note.key, content)
    if (!samePath(note.path, path)) this.owed(note)
    links.noteSaved(path, content)
    if (/\.css$|snippets\.json$/.test(path)) {
      const [{ choices }, { theme }] = await Promise.all([import('../../modes/src/api'), import('../../theme/src/api')])
      await Promise.all([choices.loadSnippets(), theme.reload()])
    }
    if (making) {
      this.making.delete(note)
      await this.ws.loadTree()
      await this.ws.fileCame(path, 'file', note.key)
    } else {
      this.ws.touched(path)
    }
    this.ws.persist()
    const { sync } = await import('../../sync-store/src/api')
    sync.wrote(path, content)
  }
}
