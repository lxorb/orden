import { account, type Account, arriving, type SignIn } from '../../accounts/src/api'
import {
  amend,
  inFront,
  isNative,
  joinPath,
  log,
  pollDelay,
  readText,
  RECONCILE_INTERVAL,
  rootedAt,
  samePath,
  stored,
  within,
  without,
} from '../../platform/src/api'
import { rooms } from '../../collab/src/api'
import { modes } from '../../modes/src/api'
import {
  backHere,
  decidedHere,
  type Folded,
  type Joined,
  type Mirror,
  mirrorHolding,
  MIRRORS_KEY,
  newMirror,
  notePass,
  record,
  removedHere,
  savedRecord,
  type Tracked,
  type Waiting,
} from '../../sync-mirror/src/api'
import type { HoldCheck } from '@orden/sync-core'
import { needPort, type SyncPairing, type SyncWorkspacePort, unawaited, untilLoaded } from '@orden/contracts'
import type { FileOp } from '../../file-ops/src/api'
import { unixLines } from '../../documents/src/api'
import type { Status } from './status'

const NUDGE_DELAY = 2_000
type OnFirst = Account & { syncVersion: 1 }
export const onFirst = (user: Account): user is OnFirst => user.syncVersion === 1
const workspace = (): SyncWorkspacePort => needPort('sync.workspace')
export async function owing(signIn: SignIn | null, loaded = untilLoaded) {
  const owed = await loaded(() => import('../../space-owed/src/api'))
  const who = owed.holder()
  return signIn?.stands() && who ? { ...owed, signIn, who } : null
}
class FirstEngine {
  status = $state<Status>('off')
  lastError = $state<string | null>(null)
  lastSyncedAt = $state<number | null>(null)
  private mirrors = $state.raw<Record<string, Mirror>>({})
  private moving = $state.raw<readonly { path: string; tracked: Tracked }[]>([])
  private timer: (() => void) | null = null
  private dueAt = 0
  private running = false
  private readonly going = new Set<Promise<boolean>>()
  private rested = false
  private ticking = false
  private owed = true
  private spacesOwe = () => false
  private quiet = 0
  private reconciledAt = 0
  private first = true
  private seen = false
  readonly owner: string
  get spaceIds(): Record<string, string> {
    return Object.fromEntries(Object.values(this.mirrors).map(({ root, spaceId }) => [root, spaceId]))
  }
  constructor({ id }: OnFirst) {
    this.owner = id
    const saved = savedRecord(stored(MIRRORS_KEY))
    if (!saved || (saved.whose !== null && saved.whose !== id)) return
    this.mirrors = saved.mirrors
    this.seen = saved.seen
  }
  start(): void {
    document.addEventListener('visibilitychange', this.onVisibility)
    window.addEventListener('focus', this.onReturn)
    if (this.seen) arriving.settled()
    else arriving.begin()
    this.schedule(0)
  }
  rest(): Promise<unknown> | null {
    this.rested = true
    this.timer?.()
    this.timer = null
    document.removeEventListener('visibilitychange', this.onVisibility)
    window.removeEventListener('focus', this.onReturn)
    this.status = 'off'
    return this.going.size ? Promise.allSettled(this.going) : null
  }
  private get signIn() {
    return account.user?.id === this.owner ? account.signIn : null
  }
  get passing(): boolean {
    return this.running
  }
  private failed(error: unknown): void {
    this.status = 'error'
    this.lastError = error instanceof Error ? error.message : 'sync failed'
  }
  private readonly pairing: SyncPairing = {
    pairs: () =>
      Object.values(this.mirrors).map((one) => ({
        root: one.root,
        spaceId: one.spaceId,
        shared: one.shared,
      })),
    pair: (root, spaceId, shared) => {
      this.mirrors[this.keyAt(root) ?? root] = newMirror(spaceId, root, shared)
    },
    unpair: (root) => {
      this.mirrors = without(this.mirrors, this.keyAt(root) ?? root)
    },
    share: (root, shared) => {
      const mirror = this.mirrorAt(root)
      if (mirror) mirror.shared = shared
    },
  }
  private keyAt(root: string): string | undefined {
    if (this.mirrors[root]) return root
    return Object.keys(this.mirrors).find((key) => samePath(key, root))
  }
  private mirrorAt(root: string): Mirror | undefined {
    const key = this.keyAt(root)
    return key === undefined ? undefined : this.mirrors[key]
  }
  private respell(): void {
    for (const space of workspace().spaces) {
      const key = this.keyAt(space.root)
      const mirror = this.mirrors[key ?? '']
      if (key === undefined || !mirror || key === space.root) continue
      mirror.root = space.root
      this.mirrors = { ...without(this.mirrors, key), [space.root]: mirror }
    }
  }
  private notesOnTheirWay(): number {
    let waiting = 0
    for (const mirror of Object.values(this.mirrors)) {
      if (mirror.cursor !== 0) continue
      waiting += account.spaces.find((one) => one.id === mirror.spaceId)?.notes ?? 0
    }
    return waiting
  }
  private readonly pulling = new Set<string>()
  private readonly toldUnwritten = new Set<string>()
  shares(root: string): boolean {
    return !!this.mirrorAt(root)?.shared
  }
  follow(op: FileOp): Promise<void> | undefined {
    this.marked(op)
    if (op.op !== 'moved') return undefined
    if (this.pulling.has(`${op.from}\n${op.to}`)) return undefined
    if (op.kind !== 'space') return this.moved(op.from, op.to)
    const name = workspace().spaces.find((one) => samePath(one.root, op.to))?.name
    return name === undefined ? undefined : this.renamed(op.from, op.to, name)
  }
  marked(op: FileOp) {
    const from = op.op === 'removed' ? op.path : op.op === 'moved' ? op.from : null
    const to = op.op === 'created' ? op.path : op.op === 'moved' ? op.to : null
    let marked = false
    for (const mirror of Object.values(this.mirrors)) {
      if (this.reads(mirror.spaceId)) continue
      const stays = to !== null && within(mirror.root, to) !== null
      if (from !== null && !stays && !op.outside && removedHere(mirror, from)) marked = true
      if (to !== null && backHere(mirror, to)) marked = true
    }
    if (marked) this.save()
  }
  async renamed(from: string, to: string, name: string) {
    const key = this.keyAt(from)
    const mirror = key === undefined ? undefined : this.mirrors[key]
    if (key === undefined || !mirror) return
    mirror.root = to
    this.mirrors = { ...without(this.mirrors, key), [to]: mirror }
    this.save()
    const { signIn } = this
    const listed = account.spaces.find((one) => one.id === mirror.spaceId)
    const { manages } = await import('../../sync-client/src/api')
    if (listed && !manages(listed)) return
    const owes = await owing(signIn)
    if (owes) await owes.sendName(owes.signIn, owes.who, mirror.spaceId, name)
  }
  async moved(from: string, to: string) {
    const { signIn } = this
    if (!signIn) return
    const moving = this.movingFrom(from, to)
    if (moving.length) this.moving = [...this.moving, ...moving]
    const held = new Set(record.clashes.map((one) => one.id))
    try {
      const { movedHere } = await notePass()
      for (const mirror of Object.values(this.mirrors)) {
        if (await movedHere(mirror, signIn, from, to, held, (one) => record.clash(one))) this.save()
      }
    } finally {
      if (moving.length) this.moving = this.moving.filter((one) => !moving.includes(one))
    }
  }
  decided(id: string, version: number) {
    if (Object.values(this.mirrors).some((mirror) => decidedHere(mirror, id, version))) this.save()
  }
  private movingFrom(from: string, to: string): { path: string; tracked: Tracked }[] {
    const out: { path: string; tracked: Tracked }[] = []
    for (const mirror of Object.values(this.mirrors)) {
      const was = within(mirror.root, from)
      const now = within(mirror.root, to)
      if (!was || !now) continue
      for (const [path, tracked] of Object.entries(mirror.notes)) {
        if (path !== was && !path.startsWith(`${was}/`)) continue
        out.push({ path: joinPath(mirror.root, now + path.slice(was.length)), tracked })
      }
    }
    return out
  }
  forget(root: string): void {
    this.mirrors = without(this.mirrors, this.keyAt(root) ?? root)
    this.save()
  }
  nudge() {
    if (!this.timer) return
    this.quiet = 0
    this.owed = true
    if (!this.ticking) this.schedule(Math.min(NUDGE_DELAY, Math.max(0, this.dueAt - Date.now())))
  }
  private readonly onVisibility = () => {
    if (!document.hidden) this.onReturn()
    else if (!this.owed) this.schedule()
  }
  private readonly onReturn = () => {
    if (!this.timer) return
    this.quiet = 0
    this.reconciledAt = 0
    this.schedule(0)
  }
  private schedule(delay = pollDelay(this.quiet, document.hidden)) {
    this.timer?.()
    this.dueAt = Date.now() + delay
    this.timer = inFront(
      () => void this.tick(),
      delay,
      () => this.owed || this.spacesOwe(),
    )
  }
  private taken(): boolean {
    const owed = this.owed
    this.owed = false
    return owed
  }
  private async tick() {
    const sending = this.taken()
    let moved = false
    this.ticking = true
    try {
      moved = await this.passNow()
    } catch (error) {
      if (!this.rested) this.failed(error)
    } finally {
      this.ticking = false
    }
    if (this.rested) return
    const nudged = this.owed
    this.owed ||= sending && (this.status === 'error' || this.status === 'offline')
    this.quiet = moved || nudged ? 0 : Math.min(this.quiet + 1, 8)
    this.schedule(nudged ? NUDGE_DELAY : undefined)
  }
  async passNow(): Promise<boolean> {
    if (this.rested) return false
    const going = this.pass()
    this.going.add(going)
    try {
      return await going
    } finally {
      this.going.delete(going)
    }
  }
  private async pass(): Promise<boolean> {
    const first = this.first
    this.first = false
    try {
      this.spacesOwe = (await import('../../space-owed/src/api')).spacesOwe
      await this.reconcile()
      if (first) arriving.expect(this.notesOnTheirWay())
      return !this.rested && (await this.run())
    } finally {
      if (first) arriving.settled()
    }
  }
  private async reconcile() {
    const { signIn } = this
    if (!signIn) return
    this.respell()
    const held = new Set(Object.values(this.mirrors).map((one) => one.spaceId))
    const missing =
      workspace().spaces.some((space) => !this.mirrors[space.root]) || account.spaces.some((one) => !held.has(one.id))
    const due = Date.now() - this.reconciledAt >= RECONCILE_INTERVAL
    if (!missing && !due) return
    try {
      await account.loadSpaces()
      this.reconciledAt = Date.now()
    } catch {
      return
    }
    if (this.rested || !signIn.stands()) return
    await needPort('sync.pairing').pairSpaces(signIn, this.pairing)
    this.save()
  }
  remoteIdFor(root: string): string | null {
    return this.mirrorAt(root)?.spaceId ?? null
  }
  roleKept(root: string): string | null {
    const mirror = this.mirrorAt(root)
    return mirror && !mirror.shared ? 'owner' : null
  }
  private reads(spaceId: string): boolean {
    return account.spaces.find((one) => one.id === spaceId)?.role === 'read'
  }
  async broughtBack(id: string, path: string): Promise<boolean> {
    return this.tracked(path)?.id === id && (await this.holds(path))
  }
  fileOf(id: string): string | null {
    for (const mirror of Object.values(this.mirrors)) {
      for (const [path, held] of Object.entries(mirror.notes)) {
        if (held.id === id) return joinPath(mirror.root, path)
      }
    }
    return null
  }
  tracked(path: string): { id: string; version: number; hash: string } | null {
    for (const mirror of Object.values(this.mirrors)) {
      const relative = within(mirror.root, path)
      const held = relative === null ? undefined : mirror.notes[relative]
      if (held) return { id: held.id, version: held.version, hash: held.hash }
    }
    const moving = this.moving.find((one) => samePath(one.path, path))?.tracked
    return moving ? { id: moving.id, version: moving.version, hash: moving.hash } : null
  }
  async holds(path: string, how: HoldCheck = {}): Promise<boolean> {
    for (const mirror of Object.values(this.mirrors)) {
      const relative = within(mirror.root, path)
      if (relative === null) continue
      const { mirrorHolds } = await mirrorHolding()
      return mirrorHolds(mirror, relative, path, how)
    }
    return false
  }
  private waiting(mirror: Mirror, joined: Joined): Waiting {
    const open = new Set([...workspace().openPaths].flatMap((one) => within(mirror.root, one) ?? []))
    return {
      listed: (paths) => arriving.listing(paths),
      notWritten: (path) => this.notWritten(joinPath(mirror.root, path)),
      wrote: (path) => {
        arriving.arrived()
        void workspace().arrived(path)
        void this.refresh(path, joined)
      },
      save: () => this.save(),
      moved: async (from, to) => {
        const key = `${from}\n${to}`
        this.pulling.add(key)
        try {
          await workspace().fileMoved(from, to, 'file')
          await workspace().undoneMoved(from, to)
        } finally {
          this.pulling.delete(key)
        }
      },
      wanted: open,
      rule: modes.conflicts,
      clashed: (clash) => record.clash(clash),
      held: record.held,
      asked: (id) => record.clashes.find((one) => one.id === id)?.version,
      kept: (path) => workspace().archivedIn(mirror.root, path),
    }
  }
  private async refresh(path: string, joined: Joined) {
    const id = this.tracked(path)?.id
    if (id !== undefined && joined.has(id)) return
    const shown = workspace().shownText(path)
    if (shown === null) return
    const content = await readText(path)
    if (content === null || unixLines(content) === shown) return
    if (id !== undefined) rooms.letGoUnreached(id)
    await workspace().wroteHere(path)
  }
  private notWritten(path: string) {
    if (this.toldUnwritten.has(path)) return
    this.toldUnwritten.add(path)
    void untilLoaded(() => import('../../sync-client/src/api')).then(({ unsynced }) =>
      unsynced.show(path.split(/[\\/]/).pop() ?? path),
    )
  }
  async run(): Promise<boolean> {
    if (this.running) this.owed = true
    const { signIn } = this
    if (this.running || !signIn) return false
    const joined: Joined = { has: (id) => rooms.carries(id), words: (id) => rooms.wordsOf(id) }
    this.running = true
    this.status = 'syncing'
    this.lastError = null
    let moved = false as boolean
    let shown = false as boolean
    try {
      const { pull, push } = await notePass()
      const { eachDue } = await import('../../sync-client/src/api')
      this.respell()
      const mirrors = new Map(Object.values(this.mirrors).map((one) => [one.root, one]))
      await eachDue(
        new Set(mirrors.keys()),
        () => true,
        async (root) => {
          const mirror = mirrors.get(root)
          if (!mirror) return
          if (rootedAt(workspace().spaces, mirror.root) === undefined) return
          const waiting = this.waiting(mirror, joined)
          if (await pull(mirror, signIn, joined, waiting)) {
            moved = true
            if (samePath(mirror.root, workspace().activeSpace?.root)) shown = true
          }
          if (this.reads(mirror.spaceId)) return
          const sending = {
            held: record.held,
            papers: isNative,
            ...(waiting.asked ? { asked: waiting.asked } : {}),
            ...(waiting.rule ? { rule: waiting.rule } : {}),
            ...(waiting.clashed ? { clashed: waiting.clashed } : {}),
            refused: (path: string) => this.notWritten(joinPath(mirror.root, path)),
            folded: ({ kept, gone }: Folded) => {
              void this.refresh(kept, joined)
              void workspace().fileGone(gone, 'file')
              if (samePath(mirror.root, workspace().activeSpace?.root)) shown = true
            },
          }
          if (await push(mirror, signIn, joined, sending)) moved = true
          mirror.dropped = false
        },
      )
      unawaited(
        untilLoaded(() => import('../../sync-client/src/api')).then(({ carryNow, mirroredPages }) =>
          carryNow(() => mirroredPages(Object.values(this.mirrors), workspace().spaces, (id) => this.reads(id))),
        ),
      )
      if (shown) await workspace().loadTree()
      if (moved) await workspace().leaveTheWelcomeNote()
      this.seen = true
      this.save()
      if (this.rested) return moved
      this.lastSyncedAt = Date.now()
      this.status = Object.keys(this.mirrors).length ? 'idle' : 'off'
    } catch (error) {
      this.save()
      if (this.rested) return moved
      if (account.signedOutBy(error)) {
        this.status = 'offline'
        return moved
      }
      this.failed(error)
    } finally {
      this.running = false
    }
    return moved
  }
  private save() {
    this.mirrors = { ...this.mirrors }
    if (this.write(this.mirrors)) return
    if (this.write(withoutCaches(this.mirrors))) {
      log('warn', 'sync: storage is full, so the note caches went and the cursors stayed')
      return
    }
    log('error', 'sync: storage would take no cursors, so the next pass reads the account again')
  }
  private write(mirrors: Record<string, Mirror>): boolean {
    return amend(MIRRORS_KEY, () => ({ account: this.owner, seen: this.seen, mirrors }))
  }
}
export const firstEngineFor = (user: OnFirst) => new FirstEngine(user)
function withoutCaches(mirrors: Record<string, Mirror>): Record<string, Mirror> {
  const out: Record<string, Mirror> = {}
  for (const [root, mirror] of Object.entries(mirrors)) {
    out[root] = { ...mirror, notes: {}, files: {}, dropped: true }
  }
  return out
}
