import { canWriteAt } from '../../sharing/src/api'
import { type Cause, type Saved, unawaited, type Was, WriteRefused } from '@orden/contracts'
import { flushTableEdits } from '@orden/editor'
import { pairOf } from '@orden/markdown/links'
import { freePath } from '@orden/markdown/paths'
import {
  SAVE_DELAY,
  log,
  takenOnDisk,
  holdIfFree,
  nameOf,
  samePath,
  type Share,
  within,
  joinPath,
  versionKept,
  afterQuiet,
  inTime,
  TURN_HUNG_AFTER,
} from '../../platform/src/api'
import { links } from '../../link-index/src/api'
import { owes, surfacesToWords, writeOwed, writing } from '../../parting/src/api'
import { downFor, holdsWords, type NoteDoc, type Tab, writer } from '../../documents/src/api'
import { AT_REST, type Failed, next, REFUSALS_TOLD, type Said, type SaveEvent, type Step, untried } from './owed-words'

const DEFERRED = { kind: 'deferred' } as const
type Missed = Extract<Said, { kind: 'missed' }>
type Told =
  | Exclude<Saved, { kind: 'written' }>
  | {
      readonly kind: 'written'
      readonly words: string
      readonly over: string | null
      readonly at: string
      readonly fresh: boolean
      readonly cause: Cause | null | undefined
    }
  | { readonly kind: 'placed'; readonly at: string }
interface Write {
  readonly note: NoteDoc
  to: string | null
  late: boolean
  readonly done: Promise<void>
}
interface Hold {
  readonly over: string
  readonly asks: boolean
  readonly done: Promise<void>
}
interface Writes {
  readonly tabs: Tab[]
  readonly documents: NoteDoc[]
  readonly active: Tab | null
  readonly previewTabId: string | null
  isShown(note: NoteDoc): boolean
  keep(id: string): void
  scheduleSession(): void
  persist(): void
  wroteAll(path: string, by: Share, words: string): void
  loadTree(): Promise<void>
  nameTaken(folder: string): (name: string) => boolean
  born(path: string): void
  touched(path: string): void
  fileCame(path: string, kind: 'file' | 'folder', back: null, key: string): Promise<void>
  keepPaper(note: NoteDoc, path: string): Promise<void>
  goesDown(note: NoteDoc, path: string, was: Was): Promise<void>
}
const saveRetryDelay = (tries: number): number => Math.min(2_000 * 2 ** Math.max(0, tries - 1), 60_000)
export const IN_THE_AIR_AT_MOST = 10_000
const TOLD_AFTER = REFUSALS_TOLD * TURN_HUNG_AFTER
export class Saving {
  private readonly soon = afterQuiet(() => this.saveWaiting(), SAVE_DELAY)
  private readonly retry = afterQuiet(
    () => this.saveWaiting(),
    () =>
      saveRetryDelay(
        [...this.steps.values()].reduce((least, { failed }) => Math.min(least, failed?.times ?? least), Infinity),
      ),
  )
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- nothing renders from it
  private readonly steps = new Map<NoteDoc, Step<Write>>()
  private failures = $state.raw<readonly (readonly [NoteDoc, Failed])[]>([])
  private holds: readonly Hold[] = []
  constructor(private readonly ws: Writes) {
    owes('last', () => this.ws.persist())
    owes('last', () => writing(this.settled()))
  }
  edited(note: NoteDoc) {
    const preview = this.ws.tabs.find((tab) => tab.id === this.ws.previewTabId)
    if (preview?.note === note) this.ws.keep(preview.id)
    this.owed(note)
    this.ws.scheduleSession()
  }
  owed(note: NoteDoc) {
    if (note.shared !== null || note.path === null || !holdsWords(note.kind)) return
    this.step(note, { kind: 'owed' })
    this.soon()
  }
  private step(note: NoteDoc, event: SaveEvent<Write>) {
    const now = next(this.steps.get(note) ?? AT_REST, event)
    if (now.owes === 'nothing' && !now.air.length && !now.placed) this.steps.delete(note)
    else this.steps.set(note, now)
    this.failures = [...this.steps].flatMap(([one, { failed }]) => (failed ? [[one, failed] as const] : []))
  }
  private get owing(): NoteDoc[] {
    return [...this.steps].flatMap(([note, { owes }]) => (owes === 'write' ? note : []))
  }
  private get writes(): Write[] {
    return [...this.steps.values()].flatMap(({ air }) => air)
  }
  get unwritten(): NoteDoc[] {
    return [...this.steps].flatMap(([note, { owes, air }]) =>
      note.path !== null && (air.length > 0 || owes === 'write' || (owes === 'answer' && note.dirty)) ? note : [],
    )
  }
  rolesChanged() {
    for (const note of this.ws.documents) if (note.dirty) this.owed(note)
  }
  wordsNow() {
    flushTableEdits()
    surfacesToWords()
  }
  restoreVersion(text: string, note: NoteDoc) {
    note.replace(text)
    note.restoredAt = note.revision
  }
  hurry() {
    if (!this.owing.length) return
    this.soon.cancel()
    void this.saveWaiting()
  }
  sentAndBack(atMost: number): Promise<boolean> {
    this.soon.flush()
    return inTime(Promise.all(this.writes.map((one) => one.done)), atMost)
  }
  closed(note: NoteDoc) {
    if (!this.ws.isShown(note)) this.hurry()
  }
  async writeNow(): Promise<void> {
    flushTableEdits()
    writeOwed()
    const tab = this.ws.active
    if (tab) this.ws.keep(tab.id)
    await this.settled()
    const path = tab?.path ?? null
    if (tab && path !== null && holdsWords(tab.kind) && !tab.note.dirty) {
      await versionKept(path, tab.note.text)
    }
  }
  get writing(): boolean {
    return this.owing.length + this.writes.length + this.holds.length > 0
  }
  async settled(): Promise<void> {
    for (let round = 0; round < 4; round++) {
      await this.saveWaiting()
      const more = [...this.steps.values()].some((step) => step.air.length || untried(step))
      if (!more && !this.holds.length) return
      await Promise.all(this.holds.map((one) => one.done))
    }
  }
  private async saveWaiting(under: (note: NoteDoc) => boolean = () => true) {
    for (const note of this.owing.filter(under)) unawaited(this.write(note))
    await Promise.all(this.writes.filter((one) => under(one.note)).map((one) => one.done))
  }
  readonly trouble = $derived.by((): string | null => {
    for (const [note, { told, error }] of this.failures) {
      if (!told || note.path === null || !note.dirty) continue
      return error instanceof Error && error.name === 'WillNotRead'
        ? `${note.shown} could not be written: its file can’t be read. It may be over 64 MB or not UTF-8 text.`
        : `${note.shown} could not be written.`
    }
    return null
  })
  private async record(note: NoteDoc, run: (write: Write) => Promise<Told>): Promise<Told | Missed> {
    let landed: () => void = () => undefined
    const write: Write = { note, to: null, late: false, done: new Promise<void>((go) => (landed = go)) }
    this.step(note, { kind: 'sent', write })
    unawaited(inTime(write.done, TOLD_AFTER).then((back) => back || this.step(note, { kind: 'late', write })))
    const said = await run(write).catch((error: unknown) => this.missed(note, error))
    const made = said.kind === 'written' && said.fresh && this.steps.get(note)?.placed === true
    this.step(note, { kind: 'back', write, said, dirty: note.path !== null && note.dirty })
    landed()
    const left = this.steps.get(note)
    if (left?.owes === 'write') (untried(left) ? this.soon : this.retry)()
    if (said.kind === 'written') {
      await this.wrote(note, said, made).catch((error: unknown) => {
        log('error', `save: after ${said.at} was written - ${String(error)}`)
      })
    }
    return said
  }
  private missed(note: NoteDoc, error: unknown): Told | Missed {
    const refused = error instanceof WriteRefused
    log(refused ? 'warn' : 'error', `save: ${note.path ?? 'a draft'} - ${String(error)}`)
    return refused ? { kind: 'refused', why: String(error) } : { kind: 'missed', error }
  }
  async settledUnder(paths: readonly string[]): Promise<void> {
    await this.saveWaiting(({ path }) => path !== null && paths.some((one) => within(one, path) !== null))
  }
  async holding<T>(over: string, run: () => Promise<T>, stalled?: () => Promise<T>): Promise<T> {
    const sent = this.writes.filter(({ to }) => to !== null && within(over, to) !== null)
    let letGo: () => void = () => undefined
    const hold: Hold = { over, asks: !stalled, done: new Promise((go) => (letGo = go)) }
    this.holds = [...this.holds, hold]
    try {
      if (await this.landed(sent)) return await run()
      log('warn', `save: a write under ${over} has not answered, so what moves or deletes there does not wait for it`)
      return await (stalled ?? run)()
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
    const landed = await inTime(Promise.all(sent.map((one) => one.done)), IN_THE_AIR_AT_MOST)
    if (!landed) for (const one of sent) one.late = true
    return landed
  }
  write(note: NoteDoc): Promise<Told | Missed> {
    return this.record(note, (write) => this.writeOne(write, false))
  }
  async now(note: NoteDoc, path: string): Promise<Saved> {
    const said = await this.record(note, async (write) => {
      if (samePath(note.path, path)) return this.writeOne(write, true)
      this.owed(note)
      return DEFERRED
    })
    if (said.kind === 'written') return { kind: 'written', words: said.words }
    return said.kind === 'missed' || said.kind === 'placed' ? DEFERRED : said
  }
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- nothing renders from it
  private readonly claims = new Map<string, () => void>()
  private isClaimed(path: string): boolean {
    return [...this.claims.keys()].some((one) => samePath(one, path))
  }
  async place(note: NoteDoc, home: string | Promise<string | null>, file: string): Promise<string | null> {
    const said = await this.record(note, async () => this.placeIn(note, await home, file))
    if (said.kind === 'missed') throw said.error
    if (said.kind !== 'placed') return null
    try {
      return (await this.write(note)).kind === 'missed' ? null : said.at
    } finally {
      this.letGo(said.at)
    }
  }
  private letGo(path: string) {
    this.claims.get(path)?.()
    this.claims.delete(path)
  }
  private async placeIn(note: NoteDoc, folder: string | null, file: string): Promise<Told> {
    const path =
      folder === null || note.path !== null || !canWriteAt(folder) ? null : await this.claim(note, folder, file)
    if (path === null) return { kind: 'refused', why: 'it gets no file there' }
    if (note.kind === 'pages') {
      await this.ws.keepPaper(note, path).catch((error: unknown) => {
        note.path = null
        this.letGo(path)
        throw error
      })
    }
    note.name = nameOf(path)
    note.unlanded()
    this.ws.born(path)
    return { kind: 'placed', at: path }
  }
  private async claim(note: NoteDoc, folder: string, file: string): Promise<string | null> {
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
      const names = other === null ? [path] : [path, joinPath(folder, other)]
      const taken = await Promise.all(names.map(takenOnDisk)).catch((error: unknown) => {
        release()
        throw error
      })
      if (note.path !== null) {
        release()
        return null
      }
      if (taken.includes(true)) found.push(name)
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
    const out: { key: string; path: string; text: string; revision: number }[] = []
    for (const note of this.ws.documents) {
      const path = note.path
      if (path === null || !holdsWords(note.kind)) continue
      out.push({ key: note.key, path, text: note.text, revision: note.revision })
    }
    return out
  }
  private async writeOne(write: Write, waited: boolean): Promise<Told> {
    const { note } = write
    note.draw()
    const asked = note.path
    if (asked === null || !holdsWords(note.kind)) return { kind: 'gone', why: 'it has no file of words' }
    const content = note.text
    const before = note.firstVersion
    if (before !== null && before !== content) await versionKept(asked, before)
    const across = await writer()
    for (let hold = this.holdOver(note); hold; hold = this.holdOver(note)) {
      if (waited && hold.asks) {
        this.owed(note)
        return DEFERRED
      }
      if (!(await inTime(hold.done, TURN_HUNG_AFTER))) throw new Error(`what moves ${hold.over} has not come back`)
    }
    const path = note.path
    if (path === null) return { kind: 'gone', why: 'its file went' }
    const fresh = note.onDisk === null
    write.to = path
    const down = downFor(note, path)
    const landed = await across.writing(note, path, async (words, was) => {
      await this.ws.goesDown(note, path, was)
      return down(words, was)
    })
    if (landed === null) return note.path === null ? { kind: 'gone', why: 'its file went' } : DEFERRED
    const cause = note.written(path, nameOf(path), landed.revision)
    return { kind: 'written', words: landed.words, over: landed.over, at: path, fresh, cause }
  }
  private async wrote(note: NoteDoc, said: Extract<Told, { kind: 'written' }>, made: boolean) {
    const { at: path, words: content, over, fresh, cause } = said
    if (!note.dirty) this.ws.wroteAll(path, note.share, content)
    const before = note.live?.withoutOwn() ?? null
    const by = fresh && !made ? 'here' : { before: made ? null : before, after: note.text }
    links.noteSaved(path, content, by, cause)
    if (/\.css$|snippets\.json$/.test(path)) {
      const [{ choices }, { theme }] = await Promise.all([import('../../modes/src/api'), import('../../theme/src/api')])
      await Promise.all([choices.loadSnippets(), theme.reload()])
    }
    if (made) {
      await this.ws.loadTree()
      if (note.path !== null) await this.ws.fileCame(note.path, 'file', null, note.key)
    } else {
      this.ws.touched(path)
    }
    this.ws.scheduleSession()
    const { sync } = await import('../../sync-store/src/api')
    sync.wrote(path, over === null ? undefined : { words: content, over })
  }
}
