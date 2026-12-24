import { account, type Account, arriving, GUEST_WAS, type SpaceRole } from '../../accounts/src/api'
import {
  forget,
  isDesktop,
  isRecord,
  isString,
  joinPath,
  keep,
  Kept,
  log,
  parsed,
  readEach,
  samePath,
  storedText,
  within,
} from '../../platform/src/api'
import { startup } from '../../launch/src/api'
import { untrack } from 'svelte'
import { record } from '../../sync-mirror/src/api'
import type { HoldCheck } from '@orden/sync-core'
import {
  needPort,
  providePort,
  type SyncSignIn,
  unawaited,
  whenPortProvided,
  untilLoaded,
  pressLoaded,
} from '@orden/contracts'
import type { FileOp } from '../../file-ops/src/api'
import { firstEngineFor, onFirst, owing } from './first-engine.svelte'
import type { Light, Status } from './status'

const VERSION = 'orden:sync-version'
type Runner = (typeof import('../../sync-client/src/api'))['runner']
let loaded: Runner | null = null
const theRunner = async (): Promise<Runner> => {
  await startup.turn('rooms')
  loaded = (await untilLoaded(() => import('../../sync-client/src/api'))).runner
  return loaded
}
type FirstEngine = ReturnType<typeof firstEngineFor>
type By = { first: FirstEngine; engine: null } | { first: null; engine: Runner }
const SPACE_IDS = 'orden:space-ids'
const spaceIdsIn = (saved: unknown) =>
  isRecord(saved) && isString(saved.who)
    ? { who: saved.who, ids: readEach(saved.ids, (one) => (isString(one) ? one : null)) }
    : null
class Sync {
  readonly light = $state<Light>({ status: 'off', lastError: null, lastSyncedAt: null })
  private by = $state.raw<By | null>(null)
  private readonly spaceIds = new Kept(SPACE_IDS, spaceIdsIn)
  private readonly spaceIdsNow = $derived.by((): string | null => {
    const { first, engine } = this
    if (first) return JSON.stringify({ who: first.owner, ids: first.spaceIds })
    if (!engine?.engine) return null
    return JSON.stringify({ who: engine.accountNow, ids: engine.engine.core.spaceIds })
  })
  constructor() {
    $effect.root(() => {
      $effect(() => {
        const now = this.spaceIdsNow
        if (now !== null) this.spaceIds.change(() => spaceIdsIn(parsed(now)))
      })
    })
  }
  spaceIdKept(root: string): string | null {
    const kept = this.spaceIds.value
    if (kept?.who !== account.who) return null
    return Object.entries(kept.ids).find(([at]) => samePath(at, root))?.[1] ?? null
  }
  private local: Runner | null = null
  private generation = 0
  private get running(): FirstEngine | Runner | null {
    return this.by && (this.by.first ?? this.by.engine)
  }
  private get shown(): Light {
    return this.running ?? this.light
  }
  get status(): Status {
    return this.shown.status
  }
  get lastError(): string | null {
    return this.shown.lastError
  }
  get lastSyncedAt(): number | null {
    return this.shown.lastSyncedAt
  }
  get first(): FirstEngine | null {
    return this.by?.first ?? null
  }
  get engine(): Runner | null {
    return this.by?.engine ?? null
  }
  private get here(): Runner | null {
    return this.early.length ? null : (this.engine ?? this.local)
  }
  joinedOf(note: Parameters<Runner['joinedOf']>[0]): ReturnType<Runner['joinedOf']> {
    return loaded?.joinedOf(note) ?? null
  }
  get engineReady(): boolean {
    return this.by !== null
  }
  get passing(): boolean {
    return this.running?.passing ?? false
  }
  start() {
    this.generation++
    const mine = this.generation
    this.leaveLocal()
    const stopping = this.leaveEngine()
    if (!stopping) {
      this.begin()
      return
    }
    void stopping.then(() => {
      if (mine === this.generation) this.begin()
    })
  }
  private begin() {
    this.by = null
    const { user, guest } = account
    if (!user) {
      if (guest) this.startSecond(null)
      return
    }
    const was = storedText(GUEST_WAS)
    if (was === null) {
      this.beginFor(user)
      return
    }
    const mine = this.generation
    void this.handedOver(was, user.id).then(() => {
      if (mine === this.generation) this.beginFor(user)
    })
  }
  private async handedOver(guestId: string, userId: string): Promise<void> {
    try {
      const { runner } = await import('../../sync-client/src/api')
      await runner.handOver(guestId, userId)
    } catch (error) {
      log('warn', `sync: what the guest here left unsent was not handed over - ${String(error)}`)
    } finally {
      forget(GUEST_WAS)
    }
  }
  private beginFor(user: Account) {
    if (user.syncVersion === undefined) {
      this.light.status = 'offline'
      arriving.settled()
    } else if (onFirst(user) && storedText(VERSION) !== '2') this.startFirst(user)
    else this.startSecond(user)
  }
  private leaveEngine(): Promise<unknown> | null {
    const { first, engine } = this
    if (first) return first.rest()
    if (!engine) return null
    this.by = null
    return engine.stop()
  }
  private startFirst(user: Parameters<typeof firstEngineFor>[0]) {
    const first = firstEngineFor(user)
    this.by = { first, engine: null }
    first.start()
  }
  private startSecond(user: Account | null) {
    const mine = this.generation
    arriving.settled()
    void (async () => {
      const runner = await theRunner()
      if (mine !== this.generation || !account.signedIn) return
      if (user && onFirst(user)) {
        this.light.status = 'offline'
        if (!(await runner.walkBack(() => mine === this.generation)) || mine !== this.generation) return
        keep(VERSION, '1')
        this.startFirst(user)
        return
      }
      keep(VERSION, '2')
      this.by = { first: null, engine: runner }
      await runner.start()
    })()
  }
  private startLocal(mine: number) {
    if (!isDesktop) return
    void (async () => {
      const runner = await theRunner()
      await known()
      if (mine !== this.generation || account.user || account.signIn) return
      this.local = runner
      await runner.startLocal()
    })()
  }
  private leaveLocal() {
    if (!isDesktop) return
    this.local = null
    void theRunner().then((runner) => runner.dropLocal())
  }
  stop() {
    this.generation++
    const mine = this.generation
    const stopping = this.leaveEngine() ?? Promise.resolve()
    void stopping.then(() => this.startLocal(mine))
    this.light.status = 'off'
  }
  follow(op: FileOp): Promise<void> | undefined {
    const engine = this.first ?? this.here
    if (!engine) this.untilEngine((runner) => runner.follow(op))
    return engine?.follow(op)
  }
  private readonly early: { signIn: SyncSignIn; tell: (runner: Runner) => unknown }[] = []
  private untilEngine(tell: (runner: Runner) => unknown) {
    const { signIn } = account
    if (this.first || !signIn) return
    if (this.early.push({ signIn, tell }) === 1) unawaited(this.tellEarly())
  }
  private async tellEarly(): Promise<void> {
    let runner: Awaited<ReturnType<typeof theRunner>>
    try {
      runner = await theRunner()
      await known()
    } catch (error) {
      this.early.length = 0
      log('error', `sync: a change made before it started was not taken in - ${String(error)}`)
      return
    }
    const due = this.early.splice(0).filter(({ signIn }) => signIn.stands())
    await Promise.all(due.map(({ tell }) => tell(runner)))
  }
  marked(op: FileOp) {
    if (!this.local) this.first?.marked(op)
  }
  async ending(root: string, role: SpaceRole | null): Promise<{ owe: () => void; tell: () => Promise<void> }> {
    const shared = this.first?.shares(root) ?? false
    const how = shared || (role !== null && role !== 'owner') ? 'leave' : role && 'delete'
    const spaceId = this.remoteIdFor(root)
    const owes = how && spaceId !== null ? await owing(account.signIn, pressLoaded) : null
    return {
      owe: () => {
        if (owes && how && spaceId !== null) owes.oweEnd(owes.who, spaceId, how)
      },
      tell: async () => {
        if (this.local) await this.local.forget(root)
        if (spaceId === null) return
        await this.running?.forget(root)
        if (owes?.signIn.stands()) unawaited(owes.settleEnds(owes.signIn, owes.who))
      },
    }
  }
  async pushIcon(root: string, icon: string | null, tint: string | null = null) {
    const spaceId = this.remoteIdFor(root)
    const owes = await owing(account.signIn)
    if (!owes || spaceId === null) return
    await owes.sendIcon(owes.signIn, owes.who, spaceId, { icon, tint })
    await account.loadSpaces().catch(() => undefined)
  }
  async pushSpaceOrder() {
    const owes = await owing(account.signIn)
    if (!owes) return
    const order = needPort('sync.workspace')
      .spaces.map((space) => this.remoteIdFor(space.root))
      .filter((id): id is string => !!id)
    if (!order.length) return
    await owes.sendOrder(owes.signIn, owes.who, order)
    await account.loadSpaces().catch(() => undefined)
  }
  wrote(path: string): void {
    if (this.here) void this.here.wrote(path)
    else if (this.first) this.nudge()
    else this.untilEngine((runner) => runner.wrote(path))
  }
  mergeable(path: string): void {
    if (this.here) this.here.mergeable(path)
    else
      this.untilEngine((runner) => {
        runner.mergeable(path)
      })
  }
  nudge() {
    this.running?.nudge()
  }
  async pass(): Promise<boolean> {
    return (await this.running?.passNow()) ?? false
  }
  remoteIdFor(root: string): string | null {
    return this.running?.remoteIdFor(root) ?? null
  }
  roleKept(root: string): string | null {
    return this.running?.roleKept(root) ?? null
  }
  async broughtBack(id: string, path: string): Promise<boolean> {
    return (await this.running?.broughtBack(id, path)) ?? false
  }
  pathOf(id: string): string | null {
    return this.running?.fileOf(id) ?? null
  }
  entryIdAt(root: string, path: string): string | null {
    return this.engine?.tracked(joinPath(root, path))?.id ?? null
  }
  entryPathOf(root: string, id: string): string | null {
    const file = this.engine?.fileOf(id)
    return file ? within(root, file) : null
  }
  tracked(path: string): { id: string; version: number; hash: string } | null {
    return this.running?.tracked(path) ?? null
  }
  async holds(path: string, how: HoldCheck = {}): Promise<boolean> {
    return (await this.running?.holds(path, how)) ?? false
  }
}
function known(): Promise<void> {
  if (account.signedIn || !account.signIn) return Promise.resolve()
  return new Promise((resolve) => {
    const stop = $effect.root(() => {
      $effect(() => {
        if (!account.signedIn && account.signIn) return
        untrack(() => {
          queueMicrotask(() => stop())
          resolve()
        })
      })
    })
  })
}
export const sync = new Sync()
providePort('sync.store', {
  get engineReady() {
    return sync.engineReady
  },
  get passing() {
    return sync.passing
  },
  pass: () => sync.pass(),
  nudge: () => sync.nudge(),
  remoteIdFor: (root) => sync.remoteIdFor(root),
  spaceIdKept: (root) => sync.spaceIdKept(root),
  roleKept: (root) => sync.roleKept(root),
  pathOf: (id) => sync.pathOf(id),
  idOf: (path) => sync.tracked(path)?.id ?? null,
  moved: (from, to) => sync.first?.moved(from, to),
  decided: (id, version) => sync.first?.decided(id, version),
  entryIdAt: (root, path) => sync.entryIdAt(root, path),
  entryPathOf: (root, id) => sync.entryPathOf(root, id),
})
whenPortProvided('workspace.view', (view) => {
  view.follow((op) => (op.heard ? sync.marked(op) : sync.follow(op)))
  view.follow((op) => (op.heard ? undefined : record.follow(op)))
})
