import { fold } from '@orden/rooms/fold'
import { isCanvasTarget, isPagesTarget } from '@orden/markdown/links'
import { bothRewrote, mergedOn } from '@orden/sync-core'
import { ChangedSince, type Read, type Was, wasOf } from '@orden/contracts'
import {
  inTime,
  log,
  look,
  samePath,
  whenQuiet,
  waited,
  keepVersion,
  oneWriteAt,
  TURN_HUNG_AFTER,
  type Turn,
  type Windows,
  windows as theWindows,
} from '../../platform/src/api'
import { meetAcross, type NoteDoc, unixLines } from '../../documents/src/api'
import type { FileOp } from '../../file-ops/src/api'

interface Joined {
  readonly free: Promise<void>
  landing(disk: string | null, words: string | null): Promise<'go' | 'again' | 'asked' | 'unread'>
}
interface Apart {
  readonly free: Promise<void>
  hands(words: string): Promise<'taken' | 'waits' | 'none'>
}
export interface Desk {
  readonly documents: readonly NoteDoc[]
  tell(op: FileOp): Promise<unknown>
  follow(follower: (op: FileOp) => unknown): void
  loadTree(): Promise<unknown>
  loadSpaces(): Promise<unknown>
  owed(note: NoteDoc): void
  draftOf(note: NoteDoc): void
  joined(note: NoteDoc): Joined | Apart | null
  noteSaved(path: string, text: string, arrived?: boolean): void
  look(path: string): Promise<Read>
  gone(note: NoteDoc, path: string): Promise<boolean>
  keepVersion(path: string, text: string): Promise<boolean>
  pause(): Promise<unknown>
}
export interface Written {
  words: string
  revision: number
}
type Seen =
  { disk: string; read: Extract<Read, { kind: 'text' }> } | { disk: null; read: Extract<Read, { kind: 'gone' }> }
type Down = (words: string, was: Was) => Promise<unknown>
const GONE = Symbol('gone')
const RENAME_NEWS = 500
const READS = 3
const TRIES = 3
const asText = (note: NoteDoc) =>
  note.kind === 'note' && (note.path === null || !(isCanvasTarget(note.path) || isPagesTarget(note.path)))
const holdingBack = (note: NoteDoc) => note.live.holdingBack
export class Across {
  private hearing: Promise<unknown> = Promise.resolve()
  private listing = false
  private readonly sent = new WeakMap<NoteDoc, Set<{ words: string; over: string | null; landed: boolean }>>()
  private readonly listAgain = whenQuiet(() => {
    this.listing = true
    void this.desk.loadTree().finally(() => (this.listing = false))
  }, 100)
  listed() {
    if (!this.listing && !this.windows.alone) this.windows.say('list-again')
  }
  constructor(
    private readonly desk: Desk,
    private readonly windows: Windows = theWindows,
  ) {
    desk.follow((op) => {
      if (op.heard) return
      windows.say('file-op', { op: { ...op, key: undefined } })
    })
    windows.hear('list-again', () => this.listAgain())
    windows.hear('spaces-again', () => this.inTurn(() => this.desk.loadSpaces()))
    windows.hear('file-op', ({ op }) => this.inTurn(() => this.heardOp(op as FileOp)))
    windows.hear('words', ({ path, text }) => {
      this.desk.noteSaved(String(path), String(text), true)
      void this.wroteHere(String(path))
    })
    this.inTurn(() => this.caughtUp())
  }
  private async caughtUp() {
    for (const note of [...this.desk.documents]) {
      const path = note.path
      if (path === null) continue
      await this.fromDisk(note, path).catch((error: unknown) => {
        log('error', `across: ${String(error)}`)
      })
    }
  }
  private inTurn(run: () => Promise<unknown>) {
    this.hearing = this.hearing.then(run).catch((error: unknown) => {
      log('error', `across: ${String(error)}`)
    })
  }
  wroteHere(path: string): Promise<unknown> {
    this.inTurn(async () => {
      const note = this.desk.documents.find((one) => samePath(one.path, path))
      if (note) await this.fromDisk(note, path)
    })
    return this.hearing
  }
  heardSoFar(): Promise<unknown> {
    return this.hearing
  }
  async writing(note: NoteDoc, path: string, write: Down): Promise<Written | null> {
    const first = await this.turned(note, path, write)
    if (first !== GONE) return first
    await this.desk.pause()
    if (!(await inTime(this.hearing, TURN_HUNG_AFTER))) throw new Error(`where ${path} went is not known yet`)
    if (this.elsewhere(note, path)) return null
    const second = await this.turned(note, path, write)
    if (second !== GONE) return second
    this.desk.draftOf(note)
    return null
  }
  private async turned(note: NoteDoc, path: string, write: Down): Promise<Written | typeof GONE | null> {
    let alone = false
    for (let tries = 1; ; tries += 1) {
      const said = await oneWriteAt(path, (turn) => this.attempt(note, path, write, turn, alone))
      if (said === null || said === GONE || !('hands' in said)) return said
      const { latest: words, revision } = note
      const handed = await said.hands(unixLines(words))
      if (this.elsewhere(note, path)) return null
      if (handed === 'waits') {
        void said.free.then(() => this.desk.owed(note))
        return null
      }
      const now = this.desk.joined(note)
      if (handed === 'taken' && !(now && 'landing' in now)) return { words, revision }
      if (tries === TRIES) throw new Error(`${path} is on its way into sync`)
      alone = handed === 'none'
    }
  }
  private async attempt(
    note: NoteDoc,
    path: string,
    write: Down,
    turn: Turn,
    alone: boolean,
  ): Promise<Written | Apart | typeof GONE | null> {
    for (let tries = 1; ; tries += 1) {
      if (this.letGo(note, path)) return null
      try {
        return await this.steady(
          note,
          () => this.onTheDisk(path),
          (seen) => this.met(note, path, write, turn, seen, alone),
        )
      } catch (error) {
        if (!(error instanceof ChangedSince) || tries === TRIES) throw error
      }
    }
  }
  private async steady<R, T>(note: NoteDoc, read: () => Promise<R>, then: (seen: R) => T) {
    for (let reads = 0; reads < READS; reads += 1) {
      const known = note.onDisk
      const seen = await read()
      if (note.onDisk === known) return then(seen)
    }
    throw new Error(`${note.path ?? 'a draft'} was written here during every read`)
  }
  private async met(
    note: NoteDoc,
    path: string,
    write: Down,
    turn: Turn,
    seen: Seen,
    alone: boolean,
  ): Promise<Written | Apart | typeof GONE | null> {
    if (this.elsewhere(note, path)) return null
    if (seen.disk === null && note.onDisk !== null) {
      const gone = await this.desk.gone(note, path)
      if (this.elsewhere(note, path)) return null
      if (gone) return GONE
      throw new Error(`${path} is out of reach`)
    }
    const mine = seen.disk !== null && this.isSent(note, seen.disk)
    const by = this.desk.joined(note)
    if (by && 'hands' in by && !alone) return by
    const joined = by && 'landing' in by ? by : null
    if (!joined && seen.disk !== null && seen.disk !== note.onDisk) {
      await this.takeIn(note, path, seen.disk, seen.read.text)
    }
    if (this.letGo(note, path)) return null
    let { latest: words, revision } = note
    let now = unixLines(words)
    const said = await joined?.landing(seen.disk, now)
    if (said === 'again') return this.met(note, path, write, turn, seen, alone)
    if (said === 'asked') {
      void joined?.free.then(() => this.desk.owed(note))
      return null
    }
    if (said === 'unread') {
      if (asText(note)) throw new Error(`${path} is not read by sync yet`)
      if (seen.disk !== null) await this.takeIn(note, path, seen.disk, seen.read.text)
      ;({ latest: words, revision } = note)
      now = unixLines(words)
      await joined?.landing(null, now)
    }
    if (this.elsewhere(note, path)) return null
    if (!mine || seen.disk !== now) {
      await turn.write(() => this.send(note, now, seen.disk, () => write(words, wasOf(seen.read))))
    }
    if (this.elsewhere(note, path)) return null
    const sent = this.sent.get(note)
    for (const one of sent ?? []) if (one.landed) sent?.delete(one)
    note.onDisk = words
    this.windows.say('words', { path, text: words })
    return { words, revision }
  }
  private async send(note: NoteDoc, words: string, over: string | null, write: () => Promise<unknown>) {
    const sent = this.sent.get(note) ?? new Set()
    const one = { words, over, landed: false }
    this.sent.set(note, sent.add(one))
    await write().catch((error: unknown) => {
      sent.delete(one)
      throw error
    })
    one.landed = true
  }
  private isSent(note: NoteDoc, disk: string): boolean {
    return [...(this.sent.get(note) ?? [])].some((one) => one.words === disk && one.over === note.onDisk)
  }
  private sentBefore(note: NoteDoc, disk: string): boolean {
    if (!this.isSent(note, disk)) return false
    note.onDisk = disk
    if (unixLines(note.latest) !== disk) note.unlanded()
    return true
  }
  private elsewhere(note: NoteDoc, path: string): boolean {
    if (samePath(note.path, path)) return false
    if (note.path !== null) this.desk.owed(note)
    return true
  }
  private letGo(note: NoteDoc, path: string): boolean {
    if (this.elsewhere(note, path)) return true
    if (!holdingBack(note)) return false
    this.desk.owed(note)
    return true
  }
  private async onTheDisk(path: string): Promise<Seen> {
    const read = await this.desk.look(path)
    if (read.kind === 'unread') {
      throw Object.assign(new Error(`${path} would not read`), { name: 'WillNotRead' })
    }
    return read.kind === 'text' ? { disk: unixLines(read.text), read } : { disk: null, read }
  }
  private async takeIn(note: NoteDoc, path: string, disk: string, raw: string) {
    if (this.sentBefore(note, disk)) return
    if (note.onDisk === null || !asText(note)) {
      await this.desk.keepVersion(path, raw)
      const merge = asText(note) ? null : (await import('@orden/markdown/canvas-merge')).mergeCanvasFiles
      if (!samePath(note.path, path)) return
      const mine = unixLines(note.latest)
      const words = mine === note.onDisk ? disk : (merge?.(note.onDisk ?? '', mine, disk) ?? mine)
      if (words !== mine) this.into(note, mine, words)
      note.onDisk = disk
      return
    }
    const base = unixLines(note.onDisk)
    const kept = bothRewrote(base, unixLines(note.latest), disk) && (await this.desk.keepVersion(path, raw))
    if (!samePath(note.path, path)) return
    const mine = unixLines(note.latest)
    const words = mine === base ? disk : kept ? mine : mergedOn(base, mine, disk)
    if (words !== mine) this.into(note, mine, words)
    note.onDisk = disk
  }
  private into(note: NoteDoc, mine: string, words: string) {
    try {
      note.took(fold(mine, words), words)
    } catch (error) {
      log('error', `across: ${note.path ?? 'a draft'} took the whole words - ${String(error)}`)
      note.tookWhole(words)
    }
  }
  private async fromDisk(note: NoteDoc, path: string) {
    await oneWriteAt(path, async (turn) => {
      if (!samePath(note.path, path)) return
      if (note.live.holdingBack) {
        note.unlanded()
        this.desk.owed(note)
        return
      }
      await this.steady(
        note,
        () => this.onTheDisk(path).catch(() => null),
        async (seen) => {
          if (seen && seen.disk !== null && (seen.disk !== note.onDisk || this.desk.joined(note))) {
            const { disk, read } = seen
            await turn.write(() => this.tookFromDisk(note, path, disk, read.text))
          }
        },
      )
    })
  }
  private async tookFromDisk(note: NoteDoc, path: string, disk: string, raw: string) {
    const by = this.desk.joined(note)
    if (by && 'hands' in by && unixLines(note.latest) !== note.onDisk) return
    const joined = by && 'landing' in by ? by : null
    if (!joined && !note.dirty && (note.onDisk === null || !asText(note)) && !this.isSent(note, disk)) {
      note.readFromDisk(disk)
      return
    }
    try {
      if (joined) {
        const said = await joined.landing(disk, null)
        if (!samePath(note.path, path)) return
        if (said === 'go' || said === 'again') note.onDisk = disk
      } else await this.takeIn(note, path, disk, raw)
    } catch (error) {
      if (note.dirty) this.desk.owed(note)
      throw error
    }
    if (holdingBack(note)) note.unlanded()
    else if (note.latest === disk) note.landedAt(note.revision)
    else if (joined && asText(note)) note.unlanded()
    if (note.dirty) this.desk.owed(note)
  }
  private async heardOp(op: FileOp) {
    await this.desk.tell({ ...op, heard: true })
    if (op.op !== 'created' && op.kind === 'space') await this.desk.loadSpaces()
    this.listAgain()
  }
}
interface Leaves {
  forgetWithSession(clear: (kept: boolean, accountGone: boolean, user: string | null, pressed: boolean) => void): void
  signOut(how: 'told' | 'deleted' | 'expired'): Promise<unknown>
}
export function relaySignOut(account: Leaves, windows: Pick<Windows, 'say' | 'hear'>): void {
  let told = false
  account.forgetWithSession((kept, accountGone, _user, pressed) => {
    if (!told) windows.say('signed-out', { kept, accountGone, pressed })
  })
  windows.hear('signed-out', ({ accountGone, pressed }) => {
    told = true
    void account.signOut(accountGone ? 'deleted' : pressed ? 'told' : 'expired').finally(() => (told = false))
  })
}
export async function startAcross(): Promise<Across> {
  const { workspace } = await import('./workspace.svelte')
  const { links } = await import('../../link-index/src/api')
  const { sync } = await import('../../sync-store/src/api')
  const { account } = await import('../../accounts/src/api')
  const across = new Across({
    get documents() {
      return workspace.documents
    },
    tell: (op) => workspace.fileOps.tell(op),
    follow: (follower) => void workspace.fileOps.follow(follower),
    loadTree: () => workspace.loadTree(),
    loadSpaces: () => workspace.loadSpaces(),
    owed: (note) => workspace.owedWords(note),
    draftOf: (note) => workspace.fileWentFrom(note),
    joined: (note) => sync.engine?.joinedOf(note) ?? null,
    noteSaved: (path, text, arrived) => links.noteSaved(path, text, arrived),
    look: (path) => look(path),
    gone: (note, path) => workspace.goneFrom(note.seenIn, path),
    keepVersion,
    pause: () => waited(RENAME_NEWS),
  })
  meetAcross(across)
  relaySignOut(account, theWindows)
  return across
}
