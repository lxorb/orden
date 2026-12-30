import { account, arriving, type SignIn, type SpaceRole } from '../../accounts/src/api'
import { isDesktop, joinPath, log, within } from '../../platform/src/api'
import { startup } from '../../launch/src/api'
import { homeFollowed } from '../../left-spaces/src/api'
import { untrack } from 'svelte'
import type { HoldCheck } from '@orden/sync-core'
import {
  needPort,
  onceLoaded,
  providePort,
  type SyncSignIn,
  type SyncWhere,
  unawaited,
  whenPortProvided,
  pressLoaded,
} from '@orden/contracts'
import type { FileOp } from '../../file-ops/src/api'
import type { Missing } from '../../sync-client/src/api'

type Runner = (typeof import('../../sync-client/src/api'))['runner']
let loaded: Runner | null = null
const theRunner = async (): Promise<Runner> => {
  await startup.turn('rooms')
  loaded = (await import('../../sync-client/src/api')).runner
  return loaded
}
const owedPart = onceLoaded(() => import('../../space-owed/src/api'))
async function owing(signIn: SignIn | null, loading: typeof pressLoaded = (load) => load()) {
  const owed = await loading(owedPart)
  const who = owed.holder()
  return signIn?.stands() && who ? { ...owed, signIn, who } : null
}
class Sync {
  private running = $state.raw<Runner | null>(null)
  spaceIdKept(root: string): string | null {
    return homeFollowed(root, account.who)
  }
  private local = $state.raw<Runner | null>(null)
  private generation = 0
  get status(): Runner['status'] {
    return this.engine?.status ?? 'off'
  }
  get lastError(): string | null {
    return this.engine?.lastError ?? null
  }
  get lastSyncedAt(): number | null {
    return this.engine?.lastSyncedAt ?? null
  }
  get engine(): Runner | null {
    return this.running
  }
  private get here(): Runner | null {
    return this.early.length ? null : (this.engine ?? this.local)
  }
  joinedOf(note: Parameters<Runner['joinedOf']>[0]): ReturnType<Runner['joinedOf']> {
    return loaded?.joinedOf(note) ?? null
  }
  get engineReady(): boolean {
    return this.engine !== null
  }
  get passing(): boolean {
    return this.engine?.passing ?? false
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
    const { user, guest, guestLeft } = account
    if (!user) {
      if (guest) this.startEngine()
      return
    }
    if (!guestLeft) {
      this.startEngine()
      return
    }
    const mine = this.generation
    void this.handedOver(guestLeft).then(() => {
      if (mine === this.generation) this.startEngine()
    })
  }
  private async handedOver(guest: string): Promise<void> {
    try {
      const { runner } = await import('../../sync-client/src/api')
      await runner.handOver(guest)
    } catch (error) {
      log('warn', `sync: what the guest here left unsent was not handed over - ${String(error)}`)
    }
  }
  private leaveEngine(): Promise<unknown> | null {
    const { engine } = this
    this.running = null
    return engine?.stop() ?? null
  }
  private startEngine() {
    const mine = this.generation
    arriving.settled()
    void (async () => {
      const runner = await theRunner()
      if (mine !== this.generation || !account.signedIn) return
      this.running = runner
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
  }
  follow(op: FileOp): Promise<void> | undefined {
    if (!this.here) this.untilEngine((runner) => runner.follow(op))
    return this.here?.follow(op)
  }
  private readonly early: { signIn: SyncSignIn; tell: (runner: Runner) => unknown }[] = []
  private untilEngine(tell: (runner: Runner) => unknown) {
    const { signIn } = account
    if (!signIn) return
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
  async ending(root: string, role: SpaceRole | null): Promise<{ owe: () => void; tell: () => Promise<void> }> {
    const how = role && (role === 'owner' ? 'delete' : 'leave')
    const spaceId = this.remoteIdFor(root)
    const owes = how && spaceId !== null ? await owing(account.signIn, pressLoaded) : null
    return {
      owe: () => {
        if (owes && how && spaceId !== null) owes.owe(owes.who, 'end', spaceId, how)
      },
      tell: async () => {
        if (this.local) await this.local.forget(root)
        if (spaceId === null) return
        await this.engine?.forget(root)
        if (owes?.signIn.stands()) unawaited(owes.settle(owes.signIn, owes.who, 'end'))
      },
    }
  }
  async pushIcon(root: string, icon: string | null, tint: string | null = null) {
    const spaceId = this.remoteIdFor(root)
    const owes = await owing(account.signIn)
    if (!owes || spaceId === null) return
    await owes.send(owes.signIn, owes.who, 'icon', spaceId, { icon, tint })
    await account.loadSpaces().catch(() => undefined)
  }
  async pushSpaceOrder() {
    const owes = await owing(account.signIn)
    if (!owes) return
    const order = needPort('sync.workspace')
      .spaces.map((space) => this.remoteIdFor(space.root))
      .filter((id): id is string => !!id)
    if (!order.length) return
    await owes.send(owes.signIn, owes.who, 'order', 'order', order)
    await account.loadSpaces().catch(() => undefined)
  }
  wrote(path: string, saved?: Parameters<Runner['wrote']>[1]): void {
    if (this.here) void this.here.wrote(path, saved)
    else this.untilEngine((runner) => runner.wrote(path, saved))
  }
  mergeable(path: string): void {
    if (this.here) this.here.mergeable(path)
    else
      this.untilEngine((runner) => {
        runner.mergeable(path)
      })
  }
  folderGone(root: string): boolean {
    return (this.engine ?? this.local)?.folderGone(root) ?? false
  }
  async folderChosen(root: string): Promise<void> {
    await (this.engine ?? this.local)?.folderChosen(root)
  }
  async spaceRemoved(root: string): Promise<void> {
    await this.local?.forget(root)
    this.nudge('everywhere')
  }
  nudge(where: SyncWhere) {
    this.engine?.nudge(where)
  }
  async missing(): Promise<Missing | null> {
    return (await this.engine?.missing()) ?? null
  }
  async pass(): Promise<boolean> {
    return (await this.engine?.passNow()) ?? false
  }
  remoteIdFor(root: string): string | null {
    return this.engine?.remoteIdFor(root) ?? null
  }
  roleKept(root: string): string | null {
    return this.engine?.roleKept(root) ?? null
  }
  async broughtBack(id: string, path: string): Promise<boolean> {
    return (await this.engine?.broughtBack(id, path)) ?? false
  }
  pathOf(id: string): string | null {
    return this.engine?.fileOf(id) ?? null
  }
  entryIdAt(root: string, path: string): string | null {
    return this.engine?.tracked(joinPath(root, path))?.id ?? null
  }
  entryPathOf(root: string, id: string): string | null {
    const file = this.engine?.fileOf(id)
    return file ? within(root, file) : null
  }
  tracked(path: string): { id: string; version: number; hash: string } | null {
    return this.engine?.tracked(path) ?? null
  }
  async holds(path: string, how: HoldCheck = {}): Promise<boolean> {
    return (await this.engine?.holds(path, how)) ?? false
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
  nudge: (where) => sync.nudge(where),
  remoteIdFor: (root) => sync.remoteIdFor(root),
  spaceIdKept: (root) => sync.spaceIdKept(root),
  roleKept: (root) => sync.roleKept(root),
  pathOf: (id) => sync.pathOf(id),
  idOf: (path) => sync.tracked(path)?.id ?? null,
  idsIn: (path) => sync.engine?.idsIn(path) ?? [],
  entryIdAt: (root, path) => sync.entryIdAt(root, path),
  entryPathOf: (root, id) => sync.entryPathOf(root, id),
})
whenPortProvided('workspace.view', (view) => {
  view.follow((op) => (op.heard ? sync.engine?.follows(op) : sync.follow(op)))
})
