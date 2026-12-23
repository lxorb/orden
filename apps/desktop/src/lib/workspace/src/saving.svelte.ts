import { BUSY, flushHeldEdits, type Saved } from '@orden/contracts'
import { flushTableEdits } from '@orden/editor'
import { freePath } from '@orden/markdown/paths'
import {
  SAVE_AT_MOST,
  SAVE_DELAY,
  saveRetryDelay,
  log,
  onDisk,
  nameOf,
  samePath,
  within,
  joinPath,
  keepVersion,
  afterQuiet,
} from '../../platform/src/api'
import { links } from '../../link-index/src/api'
import { owes, surfacesToWords, writeOwed } from '../../parting/src/api'
import { downFor, holdsWords, type NoteDoc, type Tab, isDraft, refusedSave, writer } from '../../documents/src/api'
import type { Status } from '../../sync-store/src/api'

const REFUSALS_TOLD = 3
const BUSY_TOLD = 5
const DEFERRED: Saved = { kind: 'deferred' }
interface Write {
  readonly note: NoteDoc
  to: string | null
  late: boolean
  landed: Promise<unknown>
  done: Promise<unknown>
}
interface Hold {
  readonly over: string
  readonly asks: boolean
  readonly done: Promise<void>
}
interface Failed {
  note: NoteDoc
  error: unknown
}
export interface Writes {
  readonly tabs: Tab[]
  readonly documents: NoteDoc[]
  readonly active: Tab | null
  readonly previewTabId: string | null
  isShown(note: NoteDoc): boolean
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
  private readonly owing = new Set<NoteDoc>()
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- nothing renders from it
  private readonly waiting = new Set<NoteDoc>()
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- nothing renders from it
  private readonly writes = new Set<Write>()
  private holds: readonly Hold[] = []
  private readonly making = new WeakSet<NoteDoc>()
  constructor(private readonly ws: Writes) {
    owes('last', () => this.ws.persist())
    owes('last', () => this.hurry())
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('blur', () => this.hurry())
      window.addEventListener('pagehide', () => this.ws.persist())
      window.addEventListener('pagehide', () => this.hurry())
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') this.hurry()
      })
    }
  }
  edited(note: NoteDoc) {
    const preview = this.ws.tabs.find((tab) => tab.id === this.ws.previewTabId)
    if (preview?.note === note) this.ws.keep(preview.id)
    this.owed(note)
    this.ws.scheduleSession()
  }
  owed(note: NoteDoc) {
    if (this.owe(note)) this.soon()
  }
  private owe(note: NoteDoc): boolean {
    if (note.shared !== null || note.reads || !holdsWords(note.kind) || isDraft(note)) return false
    this.owing.add(note)
    return true
  }
  get unwritten(): NoteDoc[] {
    const writing = [...this.writes].map((one) => one.note)
    const waiting = [...this.waiting].filter((note) => note.dirty)
    return [...this.owing, ...writing, ...waiting].filter((note) => note.path !== null)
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
    if (!this.owing.size) return
    this.soon.cancel()
    void this.saveWaiting()
  }
  closed(note: NoteDoc) {
    if (!this.ws.isShown(note)) this.hurry()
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
      await keepVersion(path, tab.note.text)
    }
  }
  get writing(): boolean {
    return this.owing.size + this.writes.size + this.holds.length > 0
  }
  async settled(): Promise<void> {
    for (let round = 0; round < 4; round++) {
      if (this.owing.size) await this.saveWaiting()
      const work = [...this.writes, ...this.holds].map((one) => one.done)
      if (!work.length) return
      await Promise.all(work)
    }
  }
  private async saveWaiting() {
    if (!(await this.save([...this.owing]))) return
    this.failures = 0
    if (this.said) await this.untell()
  }
  private async save(notes: readonly NoteDoc[]): Promise<boolean> {
    for (const note of notes) this.owing.delete(note)
    const missed: Failed[] = []
    await Promise.all(
      notes.map((note) =>
        this.write(note).catch((error: unknown) => {
          if (!this.missed(note, error)) return
          this.owing.add(note)
          missed.push({ note, error })
        }),
      ),
    )
    return this.failed(missed[0])
  }
  private missed(note: NoteDoc, error: unknown): boolean {
    if (refusedSave(note.path, error)) return false
    log('error', `save: ${note.path ?? 'a draft'} - ${String(error)}`)
    return true
  }
  private async failed(first: Failed | undefined): Promise<boolean> {
    if (!first) return true
    this.failures += 1
    this.retry()
    if (this.failures >= (String(first.error) === BUSY ? BUSY_TOLD : REFUSALS_TOLD)) await this.tell(first)
    return false
  }
  private async tell({ note, error }: Failed) {
    const { sync } = await import('../../sync-store/src/api')
    if (this.said) return
    const said =
      error instanceof Error && error.name === 'WillNotRead'
        ? `${note.shown} could not be written: its file can’t be read. It may be over 64 MB or not UTF-8 text.`
        : `${note.shown} could not be written.`
    this.said = { error: said, was: sync.status === 'error' ? 'off' : sync.status }
    sync.status = 'error'
    sync.lastError = said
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
  private record<T>(note: NoteDoc, run: (write: Write) => Promise<T>): Promise<T> {
    const write: Write = { note, to: null, late: false, landed: Promise.resolve(), done: Promise.resolve() }
    this.writes.add(write)
    const work = run(write).finally(() => this.writes.delete(write))
    write.done = work.catch(() => undefined)
    return work
  }
  async settledUnder(paths: readonly string[]): Promise<void> {
    const under = ({ path }: NoteDoc) => path !== null && paths.some((one) => within(one, path) !== null)
    await this.save([...this.owing].filter(under))
    await Promise.all([...this.writes].filter((one) => under(one.note)).map((one) => one.done))
  }
  async holding<T>(over: string, run: () => Promise<T>, stalled?: () => Promise<T>): Promise<T> {
    const sent = [...this.writes].filter(({ to }) => to !== null && within(over, to) !== null)
    let letGo: () => void = () => undefined
    const hold: Hold = { over, asks: !stalled, done: new Promise((go) => (letGo = go)) }
    this.holds = [...this.holds, hold]
    try {
      if (!stalled) await Promise.all(sent.map((one) => one.done))
      else if (!(await this.landed(sent))) {
        log('warn', `save: a write under ${over} has not answered, so what moves or deletes there does not wait for it`)
        return await stalled()
      }
      return await run()
    } finally {
      this.holds = this.holds.filter((one) => one !== hold)
      letGo()
    }
  }
  private holdOver({ path }: NoteDoc): Hold | undefined {
    return path === null ? undefined : this.holds.find((one) => within(one.over, path) !== null)
  }
  private async landed(sent: readonly Write[]): Promise<boolean> {
    if (sent.some((one) => one.late)) return false
    let timer: ReturnType<typeof setTimeout> | undefined
    const late = new Promise<boolean>((go) => {
      timer = setTimeout(() => go(false), IN_THE_AIR_AT_MOST)
    })
    const inTime = await Promise.race([Promise.all(sent.map((one) => one.landed)).then(() => true), late])
    clearTimeout(timer)
    if (!inTime) for (const one of sent) one.late = true
    return inTime
  }
  write(note: NoteDoc): Promise<Saved> {
    return this.record(note, (write) => this.writeOne(write, false))
  }
  now(note: NoteDoc, path: string, first: () => Promise<unknown> = () => Promise.resolve()): Promise<Saved> {
    return this.record(note, async (write) => {
      try {
        await first()
        if (samePath(note.path, path)) return await this.writeOne(write, true)
      } catch (error) {
        if (!this.missed(note, error)) return { kind: 'refused', why: String(error) }
        this.owe(note)
        await this.failed({ note, error })
        return DEFERRED
      }
      this.owed(note)
      return DEFERRED
    })
  }
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- nothing renders from it
  private readonly claims = new Map<string, () => void>()
  private isClaimed(path: string): boolean {
    return [...this.claims.keys()].some((one) => samePath(one, path))
  }
  place(note: NoteDoc, home: string | Promise<string | null>, file: string): Promise<string | null> {
    return this.record(note, async () => {
      const folder = await home
      return folder === null ? null : this.placeIn(note, folder, file)
    })
  }
  private async placeIn(note: NoteDoc, folder: string, file: string): Promise<string | null> {
    if (note.path !== null) return null
    const { canWriteAt } = await import('../../sharing/src/api')
    if (!canWriteAt(folder)) return null
    const path = await this.claim(note, folder, file)
    if (path === null) return null
    try {
      if (note.kind === 'pages') {
        await this.ws.keepPaper(note, path).catch((error: unknown) => {
          note.path = null
          throw error
        })
      }
      note.name = nameOf(path)
      note.unlanded()
      this.making.add(note)
      this.owing.add(note)
      this.ws.born(path)
      this.soon.cancel()
      await this.saveWaiting()
    } finally {
      this.claims.get(path)?.()
      this.claims.delete(path)
    }
    return this.owing.has(note) ? null : path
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
        this.claims.set(path, release)
        return path
      }
      release()
    }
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
  private async writeOne(write: Write, waited: boolean): Promise<Saved> {
    const { note } = write
    note.flush()
    const asked = note.path
    if (asked === null || !holdsWords(note.kind)) return { kind: 'gone', why: 'it has no file of words' }
    const holding = note.arrivals
    const content = note.text
    const before = note.firstVersion()
    if (before?.trim() && before !== content) {
      await keepVersion(asked, before)
    }
    const across = await writer()
    for (let hold = this.holdOver(note); hold; hold = this.holdOver(note)) {
      if (waited && hold.asks) {
        this.owed(note)
        return DEFERRED
      }
      await hold.done
    }
    const path = note.path
    if (path === null) return { kind: 'gone', why: 'its file went' }
    if (note.arrivals !== holding) {
      console.warn(`orden: a write of ${path} was refused - those words are another note’s now`)
      return { kind: 'gone', why: 'those words are another note’s now' }
    }
    const fresh = note.onDisk === null
    write.to = path
    const sent = across.writing(note, path, downFor(note, path)).then((one) => {
      write.late = false
      if (one) note.written(path, nameOf(path), one.revision)
      return one
    })
    write.landed = sent.catch(() => undefined)
    const landed = await sent
    if (landed === null) {
      if (note.path === null) return { kind: 'gone', why: 'its file went' }
      this.waiting.add(note)
      return DEFERRED
    }
    this.waiting.delete(note)
    const made = fresh && this.making.delete(note)
    await this.wrote(note, path, landed.words, made).catch((error: unknown) => {
      log('error', `save: after ${path} was written - ${String(error)}`)
    })
    return { kind: 'written', words: landed.words }
  }
  private async wrote(note: NoteDoc, path: string, content: string, made: boolean) {
    if (!note.dirty) this.ws.wroteAll(path, note.key, content)
    if (!samePath(note.path, path)) this.owed(note)
    links.noteSaved(path, content)
    if (/\.css$|snippets\.json$/.test(path)) {
      const [{ choices }, { theme }] = await Promise.all([import('../../modes/src/api'), import('../../theme/src/api')])
      await Promise.all([choices.loadSnippets(), theme.reload()])
    }
    if (made) {
      await this.ws.loadTree()
      await this.ws.fileCame(path, 'file', note.key)
    } else {
      this.ws.touched(path)
    }
    this.ws.persist()
    const { sync } = await import('../../sync-store/src/api')
    sync.wrote(path)
  }
}
