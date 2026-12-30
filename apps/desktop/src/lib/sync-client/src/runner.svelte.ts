import { untrack } from 'svelte'
import { createSubscriber } from 'svelte/reactivity'
import {
  CHOSEN_ROOT,
  passing,
  log,
  onDisk,
  nameOf,
  movedTo,
  padGone,
  pads,
  padsHome,
  pathKey,
  samePath,
  sinceNow,
  within,
  oneWriteAt,
  type Said,
  windows,
  isRecord,
  saidElsewhere,
  writeArrivedOver,
  unturned,
} from '../../platform/src/api'
import { asides, leftRecord } from '../../sync-left/src/api'
import { type HoldCheck, isPad } from '@orden/sync-core'
import { calledAlso, landing, revived } from './revived'
import {
  providePort,
  type SyncFileDoer,
  type SyncFileHolder,
  type SyncFileOp,
  type SyncPairing,
  type SyncSignIn,
  type SyncWhere,
  unawaited,
} from '@orden/contracts'
import { owes, writing } from '../../parting/src/api'
import { keptAway } from '../../away/src/api'
import { aloneHere, holdThisWindow, keptBudget, TRIM_AFTER } from './budget'
import { links } from '../../link-index/src/api'
import { type OwedRow, oweTogether } from '../../held-database/src/api'
import { Indexing } from './indexing'
import type { Leaving } from './keeping'
import { type IndexStore, openIndex } from './index-store'
import { followRoots } from './roots'
import { invoke, isDesktop, isNative, joinPath, spacePairing, waited, workspace, type LiveNote } from './ports'
import { appWorld, lettingGo, readingFor, type Telling } from './app-world'
import type { PlaneSurface } from '@orden/markdown/plane'
import { inWords, type InWords } from '@orden/editor'
import type { Watched } from './watching'
import { rooms, whoHere } from '../../collab/src/api'
import { theme } from '../../theme/src/api'
import * as Y from 'yjs'
import { unsynced } from './unsynced.svelte'
import { asking, type Held, type HeldAnswer } from './asking.svelte'
import {
  attach,
  attachPlane,
  type Attached,
  handed,
  type Hand,
  type Handed,
  handOf,
  meetWords,
  type PlaneJoin,
  type Words,
} from './binding'
import { type Apart, type Joined, Mirrors } from './mirrors'
import { LiveRelay } from './relay'
import { failed } from './core'
import { kindOfName } from './create'
import { Engine, type AwayFile } from './engine'
import type { Saved, SpaceState } from './places'
import { type Ended, isEnded, type Query } from '@orden/scan/search/query'
import type { Found } from '@orden/scan/search/walk'
import { type Leadership, leadSync } from './lead'
import { forgetMadeDeviceId, hubDeviceOf, madeDeviceId } from './made-device'
import { changeOver, changesDone, changing } from './changing'
import { heldEach } from '../../file-ops/src/api'
import { actOf, doing, earlyOf, earlyOver } from './early'
import { acting, leaves, leftBy, owedBy, owedSync, type Owing, takeOwed } from './owed'
import { DeviceNames } from './device-names'
import { placesOf } from './placing'
import { manages } from './manages'
import { isMissing, type Missing } from './missing'
import type { Carried } from './papers-carried'
import { carryNow } from './papers-carrying'
import { holdsDocument, joinsAs, shapeOf } from './kinds'
import { wordsToKeep } from './world'
import { hub } from './hub.svelte'
import { firstPass, leftAsSent, leftFrom, type LeftKnown } from './migrate'
import { carriedFor, carriedIds, carriedKept, isLocal, LOCAL_STORE, localFirst, localSpaceId } from './local'
import { deviceOfSyncStore, forgetSyncStore, openSyncStore } from './store'
import { eachDue } from './rounds'
import { Cadence, type Moment, nextPassIn, NUDGE, RETRY_MOST, roundIn } from './cadence'
import { pairsLeft } from './left-pairs'
import {
  account,
  api,
  ApiError,
  type Claimed,
  request,
  storeRenewed,
  unlessMissing,
  usage,
} from '../../accounts/src/api'
import { holder, send, spacesOwe } from '../../space-owed/src/api'
import {
  accountHolds,
  dropLeft,
  hearUnheard,
  leaveUnsent,
  ownRoots,
  type Sent,
  sentPad,
  sentRoots,
  unsentIn,
  unsentSomewhere,
} from './left'

type Light = 'off' | 'idle' | 'syncing' | 'error' | 'offline'
const ASKS_AT_MOST = 30_000
const HOLD_ASKS = 3
const HOLD_WAITS = 2_000
const ASK_ALIVE_EVERY = 10_000
const ASK_LONGEST = 10 * 60_000
const SIGN_OUT_WAITS = 10_000
const NOTHING_SENT: Sent = new Map()
async function leftIn(accountId: string, spaceId: string, root: string): Promise<LeftKnown | null> {
  const { spaceIn, spacesLeft } = await leftRecord()
  if (isPad(spaceId)) return spaceIn(root, pads().now[accountId]?.left)
  const all = Object.values(spacesLeft(accountId))
  const left = all.filter((one) => one.spaceId === spaceId).at(-1)
  if (!left) return null
  const others = all.filter((one) => one.spaceId !== spaceId).flatMap((one) => Object.values(one.notes))
  const elsewhere = new Set(others.map((one) => one.hash))
  return { ...(await (await asides()).asidesBack(root, left)), elsewhere }
}
class Runner {
  status = $state<Light>('off')
  lastError = $state<string | null>(null)
  lastSyncedAt = $state<number | null>(null)
  heldNotes = $state.raw<readonly Held[]>([])
  private current = $state.raw<Engine | null>(null)
  get engine(): Engine | null {
    return this.local ? null : this.current
  }
  private accountId: string | null = null
  private get mine(): Engine | null {
    const now = this.holderNow()
    return this.accountId && now && now !== this.accountId ? null : this.current
  }
  get accountNow(): string | null {
    return this.accountId
  }
  holderNow(): string | null {
    const { user, guest } = account
    return user?.id ?? (guest ? `guest:${guest.id}` : null)
  }
  private stops: (() => void)[] = []
  private due = new Set<string>()
  private listOwed = false
  private namesOwed = false
  private readonly full = new Set<string>()
  private readonly cadence = new Cadence({
    run: () => this.run(),
    owed: () => this.current !== null && (this.listOwed || this.namesOwed || this.due.size > 0),
    fire: () => this.again(),
    next: () => this.nextPassIn(),
    unsent: () => spacesOwe() || (this.current !== null && unsentSomewhere(this.current)),
  })
  private quiet = 0
  private failed = 0
  private vain = 0
  private roundAt = -Infinity
  private reconciledAt = 0
  private readonly own = new Set<string>()
  private readonly bound = new Map<
    string,
    {
      engine: Engine
      id: string
      part: () => void
      plane: PlaneJoin | null
      bound: () => boolean
      waits: () => boolean
    }
  >()
  private binding = Promise.resolve()
  private watched: Watched | null = null
  private local = $state(false)
  private lane: Promise<unknown> = Promise.resolve()
  private inLane<T>(work: () => Promise<T>): Promise<T> {
    const next = this.lane.then(work)
    this.lane = next.catch(() => undefined)
    return next
  }
  async start(): Promise<void> {
    if (this.leaving) await this.leaving.catch(() => undefined)
    if (this.local) await this.inLane(() => this.carryLocal())
    if (this.current && this.attempt !== this.leadOf) await this.inLane(() => Promise.resolve())
    const id = this.holderNow()
    const user = id === null ? null : { id }
    if (!user || this.current || this.giving) return
    const mine = ++this.attempt
    const live = () => this.attempt === mine
    this.accountId = user.id
    this.hearLeader()
    const giving = new AbortController()
    this.giving = giving
    const held = await this.holdStore()
    const lead = held && !giving.signal.aborted ? await leadSync(giving.signal, user.id) : null
    if (!lead || this.giving !== giving || this.holderNow() !== user.id || !live()) {
      lead?.release()
      if (this.giving === giving) this.giving = null
      this.settleStore()
      return
    }
    this.giving = null
    this.lead = lead
    this.leadOf = mine
    this.accountId = user.id
    try {
      const engine = await this.inLane(async () => {
        if (!live()) return null
        if (account.user) await this.carryLocal()
        const claimed = account.claim()
        return claimed?.who === user.id ? this.running(claimed, live) : null
      })
      if (engine) await this.tookOver(engine)
      else if (this.lead === lead) this.letGoLead()
    } catch (error) {
      this.letGoLead()
      throw error
    }
  }
  private giving: AbortController | null = null
  private attempt = 0
  private leadOf = 0
  private lead: Leadership | null = null
  private storeLead: Leadership | null = null
  private storeWait: Promise<Leadership | null> | null = null
  private storeGiving: AbortController | null = null
  private holdStore(): Promise<Leadership | null> {
    if (this.storeLead) return Promise.resolve(this.storeLead)
    if (this.storeWait) return this.storeWait
    const giving = new AbortController()
    this.storeGiving = giving
    const wait = leadSync(giving.signal, LOCAL_STORE).then((lead) => {
      if (this.storeWait === wait) {
        this.storeWait = null
        this.storeGiving = null
      }
      if (!lead || giving.signal.aborted) {
        lead?.release()
        return null
      }
      this.storeLead = lead
      return lead
    })
    this.storeWait = wait
    return wait
  }
  private stopHolding() {
    this.storeGiving?.abort()
    this.storeGiving = null
    this.storeWait = null
  }
  private storeUses = 0
  private async usingStore<T>(work: () => Promise<T>): Promise<T | undefined> {
    this.storeUses += 1
    try {
      if (!(await this.holdStore())) return undefined
      return await work()
    } finally {
      this.storeUses -= 1
      this.settleStore()
    }
  }
  private settleStore() {
    if (this.current || this.lead || this.giving || this.storeWait || this.storeUses) return
    this.storeLead?.release()
    this.storeLead = null
  }
  private carrying = new Map<string, string>()
  private async carryLocal(): Promise<void> {
    if (!this.storeLead) return
    try {
      const engine = this.current
      if (engine && !this.local) return
      if (engine) {
        this.keepCarried(await carriedIds(engine.core.store, isLocal, account.user?.id))
        await this.letGo(true)
      } else {
        if (!isDesktop()) return
        const store = await openSyncStore(LOCAL_STORE)
        try {
          this.keepCarried(await carriedIds(store, isLocal, account.user?.id))
        } finally {
          await store.close().catch(() => undefined)
        }
      }
      await forgetSyncStore(LOCAL_STORE)
    } catch (error) {
      log('warn', `sync: the store kept signed out stays - ${String(error)}`)
    }
  }
  private keepCarried(ids: ReadonlyMap<string, string>) {
    this.carriedFrom = null
    for (const [root, kept] of ids) this.carrying.set(root, kept)
  }
  private carriedFrom: string | null = null
  private async carriedIn(engine: Engine) {
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- built and thrown away within this call
    const carried = new Map(this.carrying)
    this.carrying.clear()
    for (const space of engine.core.spaces.values()) {
      if (!(await this.firstDone(engine, space.id))) continue
      for (const root of carried.keys()) if (samePath(root, space.row.root)) carried.delete(root)
    }
    carriedKept(engine.core, carried)
    await engine.core.commit()
  }
  handOver(guest: string): Promise<void> {
    return this.inLane(() => this.handOverNow(guest))
  }
  private async handOverNow(guest: string): Promise<void> {
    const { signIn, who } = account
    if (!signIn || who === null) return
    const { spaces } = await api.listSpaces(signIn)
    const giving = new AbortController()
    const late = setTimeout(() => giving.abort(), SIGN_OUT_WAITS)
    const lead = await leadSync(giving.signal, guest)
    clearTimeout(late)
    if (!lead) return
    try {
      const store = await openSyncStore(guest)
      const engine = await Engine.start(
        appWorld(() => null, this.telling),
        store,
      )
      try {
        await engine.flush()
        const reached = new Set(spaces.map((one) => one.id))
        const found = await leftAsSent(engine.core, (id) => engine.core.firsts.has(id) && reached.has(id))
        const { leaveRecord } = await leftRecord()
        leaveRecord(who, (held) => ({ ...found, ...held }), guest)
      } finally {
        await engine.quit().catch(() => undefined)
        engine.stop()
        await store.close().catch(() => undefined)
      }
    } finally {
      lead.release()
    }
  }
  runs(engine: Engine) {
    this.current = engine
    this.status = 'idle'
    if (isNative()) return
    keptAway.reach(
      (path) => engine.awayAt(path),
      (...paths) => this.fetchAway(engine, ...paths),
    )
  }
  private async running(claimed: Claimed, live: () => boolean): Promise<Engine | null> {
    const { who, isStoreStale } = claimed
    const store = await openSyncStore(who, true, madeDeviceId(who))
    const deviceId = () => hubDeviceOf(store.opened.device, who)
    const engine = await Engine.start(appWorld(signInOf(who), this.telling, deviceId), store, {
      names: (device) => this.nameOf(device),
    })
    if (!live() || this.accountId !== who) {
      await store.close()
      return null
    }
    if (isStoreStale) {
      if (isNative()) for (const space of engine.core.spaces.values()) engine.core.rootCopied(space, space.row.root)
      await engine.core.commit()
      storeRenewed(claimed)
    }
    this.runs(engine)
    await followRoots(engine.core)
    if (!isNative()) {
      const store = await openIndex(who).catch(() => null)
      if (store) this.indexing = new Indexing(engine, readingFor(signInOf(who), deviceId), store)
      this.indexStore = store
    }
    await this.carriedIn(engine)
    engine.held.changed = (notes) => (this.heldNotes = notes)
    this.heldNotes = engine.held.notes
    const notes = () => this.heldNotes
    this.stops.push(
      asking.connect({
        held: {
          get notes() {
            return notes()
          },
          answer: (id, answer) => this.answer(id, answer),
        },
        store: engine.store,
        copies: engine,
        on: (type, listener) => engine.on(type, listener),
      }),
    )
    this.stops.push(
      hub.on('poke', ({ space, seq }) => {
        if (!seq && this.current?.core.spaces.has(space)) this.namesOwed = true
        this.kick({ space })
      }),
    )
    this.stops.push(
      hub.on('pad', () => {
        const space = padOf(engine)
        if (space) this.kick({ space })
      }),
    )
    this.stops.push(hub.opened(() => this.kick('everywhere')))
    const back = () => {
      if (document.visibilityState !== 'hidden') this.kick('everywhere')
    }
    const online = () => {
      engine.retryFiles()
      this.push('everywhere')
    }
    window.addEventListener('focus', back)
    window.addEventListener('online', online)
    document.addEventListener('visibilitychange', back)
    this.stops.push(() => {
      window.removeEventListener('focus', back)
      window.removeEventListener('online', online)
      document.removeEventListener('visibilitychange', back)
    })
    this.stops.push(this.followOpen(), this.followSpaces(), this.followHub())
    this.stops.push(
      workspace().placeBy(
        placesOf(
          engine,
          (root, folder) => {
            const tree = workspace().tree
            if (!tree || !samePath(tree.path, root)) return null
            return folder ? (workspace().entryAt(joinPath(root, folder))?.children ?? null) : tree.children
          },
          (path) => this.push({ paths: [path] }),
        ),
      ),
    )
    this.stops.push(
      workspace().describeBy({
        describedIn: (root) => engine.describedIn(root),
        describe: (root, patches) => engine.describe(root, patches),
      }),
    )
    rooms.drawn = () => this.rebind()
    this.stops.push(() => (rooms.drawn = null))
    this.stops.push(engine.on('placed', () => this.rebind()))
    this.stops.push(engine.on('due', ({ space }) => this.kick({ space })))
    await this.settleOwed(engine)
    if (isDesktop()) await this.watch(engine)
    else unawaited(this.unheardHeard(engine))
    this.kick('everywhere')
    return engine
  }
  private unheardHeard(engine: Engine): Promise<void> {
    return hearUnheard(engine).catch((error: unknown) => {
      log('warn', `sync: the files nobody told of were not looked for - ${String(error)}`)
    })
  }
  private sentNow(engine: Engine, roots: readonly string[]): Promise<Sent> {
    return sentRoots(engine, roots, (id) => this.firstDone(engine, id))
  }
  private async sentOf(engine: Engine | null, accountId: string): Promise<Sent> {
    if (!engine || this.local || isNative()) return NOTHING_SENT
    const roots = ownRoots(accountId)
    await workspace()
      .writesSettled()
      .catch(() => undefined)
    return this.sentNow(engine, roots).catch((error: unknown) => {
      log('warn', `sync: every space signed out of stays in this browser - ${String(error)}`)
      return NOTHING_SENT
    })
  }
  private async watch(engine: Engine): Promise<void> {
    const { watchFolders } = await import('./watching')
    const watched = await watchFolders({
      engine,
      ready: (id) => engine.core.firsts.has(id),
      told: async () => {
        await changesDone(this.accountId)
        await this.settleOwed(engine)
      },
      changed: (root, tree) => (tree ? this.push({ paths: [root] }) : this.saved(root)),
      moved: (from, to, kind) => this.telling.moved(from, to, kind),
      gone: (path) => this.telling.gone(path, 'file'),
      holding: (path, run, stalled) => this.telling.holdingWrites(path, run, stalled),
      hear: (heard) => workspace().hearSpaces(heard),
      tell: (news) => workspace().heardOutside(news),
    })
    this.watched = watched
    this.foldersTold()
    const heard = engine.on('folder', () => {
      this.foldersTold()
      this.sayRows()
      this.treeStale()
    })
    this.stops.push(() => {
      heard()
      watched.stop()
      this.watched = null
    })
  }
  async startLocal(): Promise<void> {
    if (account.user) return
    await this.usingStore(() => this.inLane(() => this.startLocalNow()))
  }
  private async startLocalNow(): Promise<void> {
    if (this.current || account.user) return
    const store = await openSyncStore(LOCAL_STORE)
    const engine = await Engine.start(
      appWorld(() => null, this.telling),
      store,
    )
    if (signedIn()) {
      engine.stop()
      await store.close().catch(() => undefined)
      return
    }
    this.local = true
    this.current = engine
    await followRoots(engine.core)
    const from = this.carriedFrom
    const carried = new Map(this.carrying)
    this.carrying.clear()
    this.carriedFrom = null
    if (from !== null) carriedKept(engine.core, carried, from)
    await engine.core.commit()
    if (!isDesktop()) this.stops.push(this.hearsWrites())
    if (isDesktop()) await this.watch(engine)
    this.stops.push(this.followSpaces())
    this.kick('everywhere')
  }
  async dropLocal(): Promise<void> {
    await this.usingStore(() => this.inLane(() => (account.user ? this.carryLocal() : Promise.resolve())))
  }
  async deviceOf(accountId: string): Promise<string | null> {
    const engine = this.engine
    if (engine && this.accountId === accountId) return engine.core.store.opened.device
    return await deviceOfSyncStore(accountId).catch(() => null)
  }
  async answer(id: string, answer: HeldAnswer): Promise<string | undefined> {
    const engine = this.current
    if (!engine) return undefined
    const space = engine.core.spaceOf(id)
    const copy = await engine.held.answer(id, answer)
    if (space) this.nudge({ space: space.id })
    this.rebind()
    if (copy) this.treeStale()
    return copy
  }
  stop(): Promise<void> {
    return this.leaving ?? this.halt()
  }
  private leaving: Promise<void> | null = null
  private halt(keepLead = false): Promise<void> {
    const at = ++this.attempt
    this.giving?.abort()
    this.giving = null
    this.stopHolding()
    this.seen = { spaces: [], notes: [], away: [] }
    this.seenAt = new Map()
    this.known = new Map()
    this.noLeader()
    for (const stop of this.hearings.splice(0)) stop()
    return this.inLane(() => this.letGo(keepLead, () => this.attempt !== at))
  }
  private async letGo(keepLead = false, overtaken: () => boolean = () => false): Promise<void> {
    for (const stop of this.stops.splice(0)) stop()
    for (const key of this.bound.keys()) rooms.letGo(key)
    this.full.clear()
    usage.syncFull(false)
    for (const one of this.bound.values()) one.part()
    this.bound.clear()
    this.cadence.stop()
    clearTimeout(this.trimTimer)
    this.awayPaths.clear()
    keptAway.clear()
    this.indexing = null
    this.indexStore?.close()
    this.indexStore = null
    const engine = this.current
    const newer = overtaken()
    this.current = null
    if (!newer) this.accountId = null
    this.local = false
    this.status = 'off'
    if (engine) {
      await engine.quit().catch(() => undefined)
      engine.stop()
      await engine.core.store.close().catch(() => undefined)
    }
    if (keepLead) return
    if (!newer || (this.lead && this.leadOf !== this.attempt)) this.letGoLead()
  }
  private letGoLead() {
    this.lead?.release()
    this.lead = null
    this.settleStore()
  }
  flushing() {
    const engine = this.current
    if (!engine) return
    writing(
      workspace()
        .writesSettled()
        .then(() => engine.flush())
        .then(() => this.sentBeforeGoing(engine))
        .catch(() => undefined),
    )
  }
  parting() {
    const engine = this.current
    if (!engine) return
    writing(
      workspace()
        .writesSettled()
        .then(() => engine.flush())
        .then(() => this.sentBeforeGoing(engine))
        .then(() => engine.quit())
        .catch(() => undefined),
    )
  }
  private async sentBeforeGoing(engine: Engine): Promise<void> {
    for (const id of [...engine.core.spaces.keys()]) {
      if (this.current !== engine || !engine.waiting(id)) continue
      await engine.pass(id).catch(() => null)
    }
  }
  private async recordFor(accountId: string, engine: Engine): Promise<void> {
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- read once at sign-out; nothing renders from it
    const done = new Set<string>()
    for (const id of engine.core.spaces.keys()) {
      if (await this.firstDone(engine, id)) done.add(id)
    }
    if (!done.size) return
    const found = await leftFrom(engine.core, (id) => done.has(id))
    const { leaveRecord } = await leftRecord()
    const [own, listed] = [true, false].map((pad) =>
      Object.entries(found).filter(([, { spaceId }]) => isPad(spaceId) === pad),
    )
    for (const [root, left] of own ?? [])
      pads().change((all) => ({ ...all, [accountId]: { folder: nameOf(root), left } }))
    leaveRecord(accountId, (held) => ({
      ...Object.fromEntries(Object.entries(held).filter(([, { spaceId }]) => !done.has(spaceId))),
      ...Object.fromEntries(listed ?? []),
    }))
  }
  signedOut(accountId: string, keepHere = false): Promise<void> {
    return this.leaves(accountId, keepHere ? NOTHING_SENT : null)
  }
  private async leaves(accountId: string, sent: Sent | null, end = () => undefined): Promise<void> {
    this.leaving ??= this.leave(accountId, sent, end)
      .catch((error: unknown) => log('warn', `sync: signing out left something behind - ${String(error)}`))
      .finally(() => (this.leaving = null))
    await this.leaving
    end()
  }
  async signOut(end: () => undefined): Promise<void> {
    if (isNative()) {
      end()
      return
    }
    await workspace()
      .writeNow()
      .catch(() => undefined)
    if (this.leaving) await this.leaving
    const { engine, accountId } = this
    if (!engine || accountId === null) {
      await Promise.race([this.passNow().catch(() => false), waited(SIGN_OUT_WAITS)])
      if ((await this.ask('unsent', {})) === true && !(await leaveUnsent())) return
      if ((await this.ask('leave', {})) !== true) end()
      return
    }
    const sent = await this.sentBeforeLeaving(engine)
    if (!sent) return
    if (this.leaving || this.accountId === accountId) await this.leaves(accountId, sent, end)
    else end()
  }
  async sentBeforeLeaving(engine: Engine): Promise<Sent | null> {
    const roots = ownRoots(this.accountId)
    const passed = sinceNow()
    for (let round = 0; ; round += 1) {
      const sent = await this.sentNow(engine, roots)
      const all = sent.size === roots.length
      if (all && (await sentPad(engine))) return sent
      if (round >= SENDING_ROUNDS || passed() >= SIGN_OUT_WAITS || this.status === 'offline') {
        return all || (await leaveUnsent()) ? sent : null
      }
      if (this.engine !== engine) return sent
      await Promise.race([this.passNow().catch(() => false), waited(SIGN_OUT_WAITS - passed())])
    }
  }
  private async leave(accountId: string, proven: Sent | null, end: () => undefined): Promise<void> {
    const engine = this.current
    const sent = proven ?? (await this.sentOf(engine, accountId))
    if (engine) {
      try {
        await this.recordFor(accountId, engine)
      } catch (error) {
        log('warn', `sync: signing out left no record - ${String(error)}`)
      }
      if (isDesktop() && !this.local) {
        const ids = await carriedIds(engine.core.store, () => true).catch(() => null)
        if (ids) {
          this.carrying.clear()
          this.keepCarried(ids)
          this.carriedFrom = accountId
        }
      }
    }
    const pad = engine && proven !== NOTHING_SENT ? await sentPad(engine).catch(() => null) : null
    const led = !!engine || !!this.lead || !!this.storeLead
    await this.halt(true)
    if (led) {
      forgetMadeDeviceId(accountId)
      try {
        const dropped = await forgetSyncStore(accountId)
          .then(() => dropLeft(accountId, sent))
          .finally(end)
        await dropped()
        if (pad && pad !== 'none') {
          await padGone(accountId, pad.root, pad.look).catch((error: unknown) => {
            log('warn', `sync: the scratchpad stays on this device - ${String(error)}`)
          })
        }
      } finally {
        this.letGoLead()
      }
      return
    }
    end()
    const giving = new AbortController()
    const late = setTimeout(() => giving.abort(), SIGN_OUT_WAITS)
    const lead = await leadSync(giving.signal, accountId)
    clearTimeout(late)
    forgetMadeDeviceId(accountId)
    await forgetSyncStore(accountId)
      .catch(() => undefined)
      .finally(() => lead?.release())
  }
  get passing(): boolean {
    return this.cadence.running !== null
  }
  async missing(): Promise<Missing | null> {
    const { engine } = this
    if (!engine) {
      const said = await this.ask('missing', {})
      return isMissing(said) ? said : null
    }
    return engine.lacking(this.reachable(engine), (id) => account.space(id)?.notes)
  }
  private reachable(engine: Engine): SpaceState[] {
    const { lockedSpaces } = account
    return [...engine.core.spaces.values()].filter((one) => !one.folderGone && !lockedSpaces.includes(one.id))
  }
  async passNow(): Promise<boolean> {
    if (!this.current) {
      await this.owing
      return this.leaderId ? (await this.ask('pass', {})) === true : false
    }
    const before = this.lastSyncedAt
    this.kick('everywhere')
    while (this.cadence.running) await this.cadence.running
    return this.lastSyncedAt !== before
  }
  kick(where: SyncWhere) {
    if (this.dueNow(where)) this.cadence.go()
  }
  push(where: SyncWhere) {
    if (!this.dueNow(where)) return
    this.startAnew()
    this.cadence.go()
  }
  nudge(where: SyncWhere) {
    if (!this.dueNow(where)) return
    this.startAnew()
    this.cadence.nudge()
  }
  private saved(path: string) {
    if (!this.current) {
      this.nudge({ paths: [path] })
      return
    }
    const space = this.current.spaceHolding(path)
    if (!space) return
    this.due.add(space.id)
    this.startAnew()
    this.cadence.nudge()
  }
  private hears(space: SpaceState) {
    space.newsCame()
    this.due.add(space.id)
  }
  private dueNow(where: SyncWhere): boolean {
    const engine = this.current
    if (!engine) {
      if (this.accountId) this.say('sync-kick', where === 'everywhere' ? {} : where)
      return false
    }
    if (where === 'everywhere') {
      this.listOwed = true
      return true
    }
    if ('space' in where) {
      const space = engine.core.spaces.get(where.space)
      if (space) this.hears(space)
      else this.listOwed = true
      return true
    }
    const spaces = where.paths.flatMap((path) => engine.spaceHolding(path) ?? [])
    for (const space of spaces) this.hears(space)
    return spaces.length > 0
  }
  private again() {
    const engine = this.current
    if (!engine) return
    for (const id of engine.core.spaces.keys()) if (engine.waiting(id)) this.due.add(id)
    if (spacesOwe()) this.listOwed = true
    this.cadence.go()
  }
  private startAnew() {
    this.quiet = 0
    this.failed = 0
    this.vain = 0
  }
  private leftWaiting(engine: Engine): boolean {
    return [...engine.core.spaces.keys()].some((id) => engine.waiting(id))
  }
  private nextPassIn(): number | null {
    const engine = this.current
    return engine && nextPassIn(this.moment(engine))
  }
  private moment(engine: Engine): Moment {
    return {
      waiting: this.leftWaiting(engine),
      local: this.local,
      hubOpen: hub.state === 'open',
      hidden: typeof document !== 'undefined' && document.hidden,
      online: this.status === 'idle' || (this.status === 'syncing' && !this.failed),
      quiet: this.quiet,
      failed: this.failed,
      vain: this.vain,
      sinceRound: performance.now() - this.roundAt,
    }
  }
  private async run(): Promise<void> {
    const engine = this.current
    if (!engine) return
    unawaited(this.settleOwed(engine))
    if (this.status !== 'error') this.status = 'syncing'
    let offline = false as boolean
    let moved = false as boolean
    const everywhere = this.listOwed || roundIn(this.moment(engine)) === 0
    const listing = everywhere || this.namesOwed
    try {
      if (listing) {
        const known = new Set(engine.core.spaces.keys())
        this.listOwed = this.namesOwed = false
        const reconciling = this.local ? this.pairLocal(engine) : this.reconcile(engine)
        await reconciling.catch((error: unknown) => {
          this.listOwed = true
          if (!unreachable(error)) throw error
          offline = true
        })
        for (const space of engine.core.spaces.values()) if (everywhere || !known.has(space.id)) this.hears(space)
      }
      let unfinished = false as boolean
      const gone: string[] = []
      await eachDue(
        this.due,
        () => this.current === engine,
        async (id) => {
          const space = engine.core.spaces.get(id)
          if (!space || account.lockedSpaces.includes(id)) return true
          if (isPad(id) && (await space.disk.missing())) await this.placedApart(engine, id)
          if (!engine.core.firsts.has(id) && !(await engine.rooted(space)) && space.folderGone) return true
          if (!(await this.firstDone(engine, id)) && isLocal(id)) {
            const carried = await carriedFor(engine.core.store, space.row.root, (path) => space.key(path))
            if (!(await engine.core.use(() => localFirst(engine.core, space, carried), space))) {
              offline = true
              return false
            }
            engine.core.firstDone(id)
            await engine.core.commit()
            this.watched?.follow()
            this.watched?.caughtUp(id)
          } else if (!(await this.firstDone(engine, id))) {
            const left = this.accountId ? await leftIn(this.accountId, id, space.row.root) : null
            const carried = await carriedFor(engine.core.store, space.row.root, (path) => space.key(path))
            const listed = () => workspace().listedSpaceAt(engine.core.spaces.get(id)?.row.root ?? '')
            const early = async () => earlyOf(await listed())
            const first = await engine.core.use(() => firstPass(engine.core, space, left, carried, early), space)
            if (first !== true) {
              offline = true
              engine.core.startOver(id)
              await engine.core.commit()
              if (first === 'stranger') await this.placedApart(engine, id)
              return false
            }
            await earlyOver([await listed()])
            this.sayRows()
            this.watched?.follow()
            this.watched?.caughtUp(id)
          }
          await engine.formerAsides(space).catch((error: unknown) => {
            log('warn', `sync: files left at a hidden name were not looked for - ${String(error)}`)
          })
          const passed = await engine.pass(id, hub.state === 'open')
          if (passed?.stranger) await this.placedApart(engine, id)
          await this.awayHeard(engine, true)
          if (passed?.reached) await this.indexHeard(engine)
          if (isPad(id)) this.padHere(space.row.root, passed?.finished === true)
          else if (!this.local) {
            this.placesHeard(engine, space.row.root)
            unawaited(
              this.describedHeard(space.row.root).catch((error: unknown) =>
                log('warn', `sync: metadata not heard: ${String(error)}`),
              ),
            )
          }
          const done = passed?.finished === true || passed?.resting === true
          if (passed?.full) this.full.add(id)
          else if (done) this.full.delete(id)
          for (const one of this.full) if (!engine.core.spaces.has(one)) this.full.delete(one)
          usage.syncFull(this.full.size > 0)
          if (!passed?.reached) offline = true
          else if (!done) unfinished = true
          if (passed && (passed.pulled || passed.pushed)) moved = true
          if (passed?.pulled && id === this.spaceOnScreen(engine)) await workspace().loadTree()
          return done
        },
        (id) => gone.push(id),
      )
      if (gone.length) {
        this.listOwed = true
        if (!listing) this.cadence.go()
      }
      this.quiet = moved ? 0 : Math.min(this.quiet + 1, 8)
      this.failed = offline || unfinished || (listing && gone.length) ? this.failed + 1 : 0
      this.vain = this.leftWaiting(engine) ? this.vain + 1 : 0
      if (this.current !== engine) return
      this.lastError = null
      if (this.local) {
        this.status = 'idle'
        return
      }
      unawaited(carryNow(() => pageNotes(engine)))
      this.lastSyncedAt = Date.now()
      this.status = offline ? 'offline' : unfinished || engine.awaitsBytes(this.reachable(engine)) ? 'syncing' : 'idle'
      if (moved) this.sayRows()
      keptAway.offline = offline
      this.trimSoon()
    } catch (error) {
      if (this.current !== engine) return
      this.failed += 1
      if (account.signedOutBy(error)) {
        this.lastError = null
        this.status = 'offline'
        return
      }
      failed('a round', error)
      this.status = 'error'
      this.lastError = error instanceof Error ? error.message : String(error)
    } finally {
      if (everywhere) this.roundAt = performance.now()
      this.rebind()
    }
  }
  private async placedApart(engine: Engine, id: string): Promise<void> {
    const space = engine.core.spaces.get(id)
    if (!space) return
    const from = space.row.root
    const own = `moved:${from}`
    this.own.add(own)
    const placed = isPad(id) ? this.freshPad() : spacePairing().placedApart(from, id)
    const root = await placed.finally(() => this.own.delete(own))
    if (root === null || this.current !== engine) return
    log('warn', `sync: ${from} could not be known as the folder of its space, which goes on in ${root}`)
    if (isPad(id)) {
      engine.core.rootCopied(space, root)
      for (const entry of space.entries.values()) if (entry.local_path) space.put(entry, { local_path: '' })
    } else engine.core.rootMoved(id, root)
    await engine.core.commit()
    this.push({ space: id })
  }
  private async describedHeard(root: string) {
    await workspace().metaFromEngine(root)
    if (!workspace().describes(root)) return
    await workspace().notesDescribed(root)
  }
  private reorders = -1
  private placesHeard(engine: Engine, root: string) {
    workspace().placesFrom(root)
    if (engine.core.reorders === this.reorders) return
    this.reorders = engine.core.reorders
    workspace().repositioned()
  }
  private firstDone(engine: Engine, id: string): Promise<boolean> {
    return Promise.resolve(engine.core.firsts.has(id))
  }
  private spaceOnScreen(engine: Engine): string | null {
    const root = workspace().activeSpace?.root
    return spaceRooted(engine.core.spaces.values(), root)?.id ?? null
  }
  private async pairLocal(engine: Engine) {
    this.reconciledAt = Date.now()
    const core = engine.core
    const roots = workspace().spaces.map((space) => space.root)
    for (const root of roots) {
      if ([...core.spaces.values()].some((space) => samePath(space.row.root, root))) continue
      core.addSpace(localSpaceId(Math.random), root, 'owner')
    }
    await core.commit()
    this.watched?.follow()
  }
  private async reconcile(engine: Engine) {
    const { signIn } = account
    if (!signIn || this.holderNow() !== this.accountId) return
    await account.loadSpaces()
    if (!signIn.stands()) return
    this.reconciledAt = Date.now()
    const core = engine.core
    const paired = new Set(core.spaces.keys())
    const pairing: SyncPairing = {
      pairs: () =>
        [...core.spaces.values()]
          .filter((space) => !isPad(space.id))
          .map((space) => ({
            root: space.row.root,
            spaceId: space.id,
            shared: space.row.role !== null && space.row.role !== 'owner',
          })),
      pair: (root, spaceId, shared) => {
        if (core.spaces.has(spaceId)) core.rootMoved(spaceId, root)
        else core.addSpace(spaceId, root, shared ? 'write' : 'owner')
      },
      unpair: (root) => {
        const space = spaceRooted(core.spaces.values(), root)
        if (space) core.forgetSpace(space.id)
      },
      share: (root, shared) => {
        const space = spaceRooted(core.spaces.values(), root)
        if (!space) return
        const role = account.spaces.find((one) => one.id === space.id)?.role ?? (shared ? 'write' : 'owner')
        if (space.row.role !== role) space.says({ role })
      },
      unsent: async (root) => {
        await workspace()
          .writesSettled()
          .catch(() => undefined)
        const space = spaceRooted(core.spaces.values(), root)
        return !!space && (!(await this.firstDone(engine, space.id)) || unsentIn(core, space))
      },
    }
    const { accountId } = this
    if (accountId) {
      const { spacesLeft } = await leftRecord()
      const local = workspace().spaces.map((space) => space.root)
      const remote = account.spaces.map((space) => ({ id: space.id, role: space.role }))
      for (const one of pairsLeft(spacesLeft(accountId), local, remote, pairing.pairs())) {
        core.addSpace(one.spaceId, one.root, one.role)
      }
    }
    await spacePairing().pairSpaces(signIn, pairing)
    await this.padMet(engine, signIn).catch((error: unknown) => {
      log('info', `sync: the scratchpad is not a note here yet - ${String(error)}`)
    })
    const met = [...core.spaces.values()].filter(({ id }) => !paired.has(id))
    await earlyOver(await Promise.all(met.map(({ row }) => workspace().listedSpaceAt(row.root))))
    await core.commit()
    if (!signIn.stands()) return
    this.watched?.follow()
    unawaited(
      this.unpairedHeard(core).catch((error: unknown) =>
        log('warn', `sync: spaces kept on this device not heard: ${String(error)}`),
      ),
    )
  }
  private async freshPad(): Promise<string | null> {
    const { accountId } = this
    if (accountId === null) return null
    try {
      const home = await padsHome()
      await invoke('create_folder', { path: home })
      return await invoke('fresh_folder', { path: joinPath(home, accountId) })
    } catch (error) {
      log('warn', `sync: the folder of the scratchpad could not be made again - ${String(error)}`)
      return null
    }
  }
  private async padMet(engine: Engine, signIn: SyncSignIn): Promise<void> {
    const { accountId } = this
    if (padOf(engine) || accountId === null || account.guest) return
    const met = await unlessMissing(request<{ space?: string }>('/v2/pad', { token: signIn, method: 'PUT' }))
    if (!met?.space) return
    const root = joinPath(await padsHome(), pads().now[accountId]?.folder ?? accountId)
    await invoke('create_folder', { path: root })
    engine.core.addSpace(met.space, root, 'owner')
  }
  private padHere(root: string, whole: boolean): void {
    const { accountId } = this
    if (!whole || accountId === null) return
    const [held, folder] = [pads().now[accountId], nameOf(root)]
    if (held?.folder === folder && held.left === undefined) return
    pads().change((all) => ({ ...all, [accountId]: { folder } }))
  }
  private async unpairedHeard(core: Engine['core']) {
    const synced = [...core.spaces.values()].map((space) => space.row.root)
    const unpaired = workspace()
      .shownSpaces.map((space) => space.root)
      .filter((root) => !synced.some((one) => samePath(one, root)))
    if (!unpaired.length) return
    for (const root of unpaired) await workspace().spaceUnpaired(root)
  }
  private readonly telling: Telling = {
    holdingWrites: (from, run, stalled) => workspace().holdingWrites(from, run, stalled),
    shows: (from, to) => workspace().showsMove(from, to),
    moved: async (from, to, kind) => {
      this.own.add(`moved:${from}`)
      try {
        await workspace().fileMoved(from, to, kind)
        await workspace().undoneMoved(from, to)
      } finally {
        this.own.delete(`moved:${from}`)
      }
    },
    gone: async (path, kind, back) => {
      this.own.add(`removed:${path}`)
      try {
        await workspace().fileGone(path, kind, back)
        workspace().heardGone(path)
        this.treeStale()
      } finally {
        this.own.delete(`removed:${path}`)
      }
    },
    written: (path, fresh) => {
      this.treeStale()
      workspace().fileWritten(path)
      if (fresh) {
        const roots = workspace().spaces.map((one) => one.root)
        void revived(
          path,
          (one) => this.tracked(one)?.id,
          roots,
          (at, id) => workspace().revived(at, id),
        ).catch(() => undefined)
      }
    },
    said: saidElsewhere,
    left: async (path) => this.accountId !== null && leftBy(this.accountId, path),
    landing: (path, run) => {
      const spaces = [...(this.current?.core.spaces.values() ?? [])]
      const space = spaces.find((one) => within(one.row.root, path) !== null)
      if (!space) return run()
      const { root } = space.row
      const coming = [...space.doing].find(([, one]) => one.t === 'write' && samePath(joinPath(root, one.to), path))
      return landing(path, coming?.[0], root, space.id, run)
    },
  }
  private treeTimer: ReturnType<typeof setTimeout> | undefined
  private treeStale() {
    clearTimeout(this.treeTimer)
    this.treeTimer = setTimeout(() => void workspace().loadTree(), 200)
  }
  private firstOver(root: string): boolean {
    const engine = this.current
    if (!engine) return this.seen.spaces.some((one) => one.done && samePath(one.root, root))
    const space = spaceRooted(engine.core.spaces.values(), root)
    return space !== undefined && engine.core.firsts.has(space.id)
  }
  readonly holder: SyncFileHolder = async (wheres, run) => {
    const { current: engine } = this
    const key = crypto.randomUUID()
    const all = engine
      ? heldEach((where, goesOn) => engine.holding(where, (at) => goesOn(at)), wheres, run)
      : changing(this.accountId, key, () => heldEach((where, goesOn) => this.heldAway(key, where, goesOn), wheres, run))
    await all.finally(() => {
      if (this.current && !this.current.core.inHand.size) this.cadence.hastens()
    })
  }
  private async heldAway(key: string, where: () => string | null, run: (at: string) => Promise<void>): Promise<void> {
    for (let asked = 0; asked < HOLD_ASKS; asked += 1) {
      if (this.current) return this.current.holding(where, (at) => run(at))
      const path = where()
      if (path === null) return
      if (!this.accountId || !this.leaderId) return run(path)
      const seen = this.seenAt.get(pathKey(path))
      const said = await this.ask('hold', { key, path, id: seen?.id }, undefined, HOLD_WAITS)
      if (!isHeldAt(said)) continue
      const { at, kind } = said
      if (at === null) return
      if (at !== path && seen) {
        this.seenAt = new Map([...this.seenAt, [pathKey(at), seen]])
        this.known = knownAt([...this.known.values(), { ...seen, path: at }])
      }
      if (at !== path && where() === path) await this.telling.moved(path, at, kind)
      return run(at)
    }
    throw new Error('the window that syncs did not answer')
  }
  private readonly turnsAway = new Map<string, Promise<void>>()
  private turnAway(accountId: string | null, key: string): Promise<void> {
    const over = this.turnsAway.get(key) ?? changeOver(accountId, key).finally(() => this.turnsAway.delete(key))
    this.turnsAway.set(key, over)
    return over
  }
  private holdsFor(key: string, path: string, id?: string): Promise<HeldAt | null> {
    const { current: engine, accountId } = this
    if (!engine) return Promise.resolve(null)
    const where = () => (id !== undefined && engine.core.spaceOf(id) ? engine.placeOf(id) : path)
    return new Promise((resolve) => {
      const held = engine.holding(where, async (at) => {
        resolve({ at, kind: engine.entryAt(at)?.kind === 'folder' ? 'folder' : 'file' })
        await this.turnAway(accountId, key)
      })
      held.then(
        () => resolve({ at: null, kind: 'file' }),
        () => resolve(null),
      )
    })
  }
  readonly doer: SyncFileDoer = (op, run) => this.does(op, () => this.recorded(op, run))
  private async recorded(op: SyncFileOp, run: () => Promise<unknown>): Promise<unknown> {
    const { root } = op
    const from = root && op.op !== 'created' ? within(root, op.op === 'moved' ? op.from : op.path) : null
    if (!root || !from || op.kind === 'space' || !account.signIn || this.firstOver(root)) return run()
    const space = await workspace().listedSpaceAt(root)
    if (space === null) return run()
    const to = op.op === 'moved' ? within(root, op.to) : null
    const idAt = (path: string) => this.tracked(path)?.id ?? null
    const world = appWorld(() => null, this.telling)
    return doing(space, root, await actOf(world, root, op.kind, from, to, idAt), run)
  }
  private async does(op: SyncFileOp, run: () => Promise<unknown>): Promise<void> {
    const engine = this.current
    if (op.kind === 'space') {
      await run()
      return
    }
    const removes = async (path: string, named?: string) => {
      const id = this.tracked(path)?.id
      const ran = await run()
      const back = typeof ran === 'string' && ran ? ran : named
      if (id && back) await calledAlso(back, id)
      return back
    }
    if (!engine) {
      const entry = this.entryOf(op)
      const key = crypto.randomUUID()
      await changing(this.accountId, key, async () => {
        if (op.op !== 'created') await this.oweOp(op, entry, key, true)
        const back = op.op === 'removed' && (await removes(op.path, op.back))
        if (op.op !== 'removed') await run()
        if (op.op !== 'created') await this.oweOp(op.op === 'removed' && back ? { ...op, back } : op, entry, key)
      }).finally(() => this.tellOwed())
      return
    }
    try {
      if (op.op === 'created') {
        await engine.making(op.path, run)
      } else if (op.op === 'moved') {
        await engine.moving(op.from, op.to, async () => {
          await run()
        })
      } else {
        await engine.removing(op.path, () => removes(op.path, op.back))
      }
    } finally {
      await this.awayHeard(engine, false)
    }
    if (engine.core.inHand.size) this.nudge(whereOf(op))
    else this.push(whereOf(op))
  }
  private awayPaths = new Map<string, string>()
  private awayOwed = false
  private awaySaid = ''
  private async awayHeard(engine: Engine, told: boolean) {
    if (isNative() || this.current !== engine) return
    if (engine.core.hands.size) {
      this.awayOwed ||= told
      return
    }
    told ||= this.awayOwed
    this.awayOwed = false
    const files = engine.awayFiles()
    const now = new Map(files.map((one) => [one.id, one.path]))
    const was = this.awayPaths
    this.awayPaths = now
    if (told) {
      for (const [id, path] of was) {
        const is = now.get(id)
        if (is !== undefined && is !== path) await this.telling.moved(path, is, 'file')
        else if (is === undefined && !engine.isLive(id)) await this.telling.gone(path, 'file')
      }
    }
    const back = keptAway.keep(files, (...paths) => this.fetchAway(engine, ...paths))
    const said = files.map((one) => `${one.id}\0${one.path}\0${String(one.size)}\0${String(one.modified)}`).join('\n')
    if (said !== this.awaySaid) {
      this.awaySaid = said
      this.sayAway(files)
    }
    if (this.indexing) keptAway.answeredBy(this.indexing.scans(), this.indexing.search)
    if (back.length || files.length !== was.size) this.treeStale()
    for (const path of back) unawaited(workspace().arrived(path))
  }
  private async fetchAway(engine: Engine, ...paths: string[]): Promise<boolean> {
    if (this.current !== engine) return false
    const here = await engine.fetch(...paths)
    if (here === 'gone') {
      for (const path of paths) keptAway.letGoUnder(path)
      return true
    }
    await this.awayHeard(engine, false)
    this.trimSoon()
    return here
  }
  private indexing: Indexing | null = null
  private indexStore: IndexStore | null = null
  private async indexHeard(engine: Engine) {
    const indexing = this.indexing
    if (!indexing || this.current !== engine) return
    const refreshed = await indexing.refresh().catch((error: unknown) => {
      log('warn', `sync: the index stays as it was - ${String(error)}`)
      return []
    })
    if (this.current !== engine || this.indexing !== indexing) return
    keptAway.answeredBy(indexing.scans(), indexing.search)
    for (const one of refreshed) links.indexed(one.root, one.scans)
    const away = engine.awayFiles()
    for (const { id, root } of engine.keepingFew()) {
      links.named(
        root,
        away.filter((one) => one.space === id).map((one) => one.relative),
      )
    }
    if (!engine.keepingFew().length) await this.awayHeard(engine, false)
  }
  private trimTimer: ReturnType<typeof setTimeout> | undefined
  private trimSoon() {
    const engine = this.current
    if (isNative() || !engine) return
    clearTimeout(this.trimTimer)
    this.trimTimer = setTimeout(() => {
      void (async () => {
        if (this.current !== engine || !(await aloneHere())) return
        const indexing = this.indexing
        const went = await engine.trim(await keptBudget(), {
          ...lettingGo,
          drop: async (path, was) => {
            if (await lettingGo.drop(path, was)) keptAway.went(path)
          },
          turn: (path, run) => oneWriteAt(path, run),
          ...(indexing ? { leaving: (one: Leaving) => indexing.leaving(one) } : {}),
        })
        if (went) await this.awayHeard(engine, false)
      })().catch((error: unknown) => log('warn', `sync: words kept stayed - ${String(error)}`))
    }, TRIM_AFTER)
  }
  private entryOf(op: SyncFileOp): string | undefined {
    return op.op === 'created' ? undefined : this.seenAt.get(pathKey(op.op === 'moved' ? op.from : op.path))?.id
  }
  private oweOp(op: SyncFileOp, entry?: string, key: string = crypto.randomUUID(), begins = false): Promise<void> {
    return this.owe(key, { kind: 'op', op: withoutKey(op), ...(entry ? { entry } : {}) }, begins)
  }
  follow(op: SyncFileOp): Promise<void> | undefined {
    const engine = this.mine
    this.follows(op)
    return engine ? this.heardOf(engine, op) : this.oweOp(op, this.entryOf(op))
  }
  follows(op: SyncFileOp): void {
    if (this.engine || op.op === 'created') return
    const from = op.op === 'moved' ? op.from : op.path
    const went = rowsIn(this.known, from)
    if (!went.length) return
    const gone = new Set(went)
    const there = went.flatMap((one) => {
      const path = op.op === 'moved' ? movedTo(one.path, from, op.to) : null
      return path === null ? [] : [{ ...one, path }]
    })
    this.known = knownAt([...[...this.known.values()].filter((one) => !gone.has(one)), ...there])
  }
  private heardOf(engine: Engine, op: SyncFileOp): Promise<void> | undefined {
    const key = op.op === 'moved' ? `moved:${op.from}` : op.op === 'removed' ? `removed:${op.path}` : ''
    if (key && this.own.has(key)) return undefined
    const done = (async () => {
      if (op.op === 'created') {
        const disk = engine.placed(op.path)?.space.disk
        const kept =
          op.kind === 'folder' || !holdsDocument(kindOfName(op.path)) ? {} : disk && (await wordsToKeep(disk, op.path))
        const mergeable = this.mergeables.delete(op.path) ? '' : undefined
        const back = op.back ? await engine.restored(op.path, op.back) : false
        if (!back && kept) await engine.created(op.path, op.kind === 'folder', kept.text, mergeable)
        else if (!back) await engine.foreign(op.path)
        this.rebind()
      } else if (op.op === 'moved') {
        if (op.kind === 'space') {
          const space = spaceRooted(engine.core.spaces.values(), op.from)
          if (space) {
            const there = spaceRooted(engine.core.spaces.values(), op.to)
            if (there && there !== space) {
              log('warn', `sync: ${op.from} became ${op.to}, which sync knows as a space already; both are kept`)
              return
            }
            engine.core.rootMoved(space.id, op.to)
            await engine.core.commit()
            unawaited(this.named(space.id, op.to))
          }
        } else {
          await engine.moved(op.from, op.to)
        }
      } else if (op.kind !== 'space') {
        await engine.removed(op.path, op.back)
      }
      this.push(whereOf(op))
    })()
    return done.catch((error: unknown) => failed(op.op, error))
  }
  private readonly mergeables = new Set<string>()
  mergeable(path: string) {
    if (!this.engine && this.accountId) this.say('sync-mergeable', { path })
    this.mergeables.add(path)
  }
  async wrote(path: string, saved?: Saved): Promise<void> {
    const engine = this.mine
    if (!engine) return this.owe(`wrote:${path}`, { kind: 'wrote', path })
    await (saved ? engine.saved(path, saved) : engine.foreign(path)).catch((error: unknown) =>
      failed(`saved ${path}`, error),
    )
    this.saved(path)
  }
  private async named(spaceId: string, root: string) {
    const { signIn } = account
    const accountId = holder()
    const listed = account.spaces.find((one) => one.id === spaceId)
    const name = unturned(workspace().spaces.find((one) => samePath(one.root, root))?.name ?? nameOf(root))
    if (!signIn || !accountId || !listed || !manages(listed) || !name || listed.name === name) return
    await send(signIn, accountId, 'name', spaceId, name)
    await account.loadSpaces().catch(() => undefined)
  }
  remoteIdFor(root: string): string | null {
    if (!this.engine) return this.seen.spaces.find((one) => samePath(one.root, root))?.id ?? null
    return spaceRooted(this.engine.core.spaces.values(), root)?.id ?? null
  }
  roleKept(root: string): string | null {
    if (!this.engine) return this.seen.spaces.find((one) => samePath(one.root, root))?.role ?? null
    return spaceRooted(this.engine.core.spaces.values(), root)?.row.role ?? null
  }
  fileOf(id: string): string | null {
    if (!this.engine) return this.seen.notes.find((one) => one.id === id)?.path ?? null
    for (const space of this.engine.core.spaces.values()) {
      const local = space.entries.get(id)?.local_path
      if (local && space.isLive(id)) return joinPath(space.row.root, local)
    }
    return null
  }
  idsIn(path: string): string[] {
    if (!this.engine) return rowsIn(this.known, path).map(({ id }) => id)
    const placed = this.engine.placed(path)
    return placed?.space.idsIn(placed.path) ?? []
  }
  tracked(path: string): { id: string; version: number; hash: string } | null {
    if (!this.engine) return this.known.get(pathKey(path)) ?? null
    const engine = this.engine
    const entry = engine.entryAt(path)
    if (entry?.seq == null) return null
    return {
      id: entry.id,
      version: engine.core.numbers.get(entry.id)?.seq ?? 0,
      hash: entry.written_hash ?? '',
    }
  }
  async idAt(path: string): Promise<IdAt> {
    if (this.engine) return idIn(this.engine, path, this.reconciledAt > 0)
    if (!this.accountId || !this.leaderId) return { none: 'not-running' }
    const said = await this.ask('id-at', { path })
    return isIdAt(said) ? said : { none: 'not-running' }
  }
  async broughtBack(id: string, path: string): Promise<boolean> {
    const at = await this.idAt(path)
    return 'id' in at && at.id === id && (await this.holds(path))
  }
  async holds(path: string, how: HoldCheck = {}): Promise<boolean> {
    if (!this.engine && this.accountId) return (await this.ask('holds', { path })) === true
    if (keptAway.at(path)) return true
    return !!this.engine && (await accountHolds(this.engine, path, how))
  }
  folderGone(root: string): boolean {
    this.followsFolders()
    const engine = this.current
    if (!engine) return this.seen.spaces.some((one) => one.gone && samePath(one.root, root))
    return spaceRooted(engine.core.spaces.values(), root)?.folderGone ?? false
  }
  async folderChosen(root: string): Promise<void> {
    const engine = this.current
    if (!engine) {
      await this.ask('folder-chosen', { root })
      return
    }
    const space = spaceRooted(engine.core.spaces.values(), root)
    if (!space) return
    await engine.core.use(() => {
      engine.core.rootSeen(space, { rootId: CHOSEN_ROOT, left: undefined })
      return engine.core.commit()
    }, space)
    this.watched?.look(root)
    this.push({ space: space.id })
  }
  async forget(root: string): Promise<void> {
    if (!this.current && this.accountId) {
      await this.ask('forget', { root })
      return
    }
    const engine = this.current
    const space = engine ? spaceRooted(engine.core.spaces.values(), root) : undefined
    if (space) engine?.core.forgetSpace(space.id)
    await engine?.core.commit()
  }
  private readonly names = new DeviceNames(
    () => this.holderNow(),
    () => account.signIn,
  )
  private nameOf(device: string | null): Promise<string> {
    return this.names.of(this.accountId, device)
  }
  private foldersTold = (): void => undefined
  private readonly followsFolders = createSubscriber((update) => {
    this.foldersTold = update
  })
  private seen = $state.raw<Rows>({ spaces: [], notes: [] })
  private seenAt = $state.raw(new Map<string, { id: string; version: number; hash: string }>())
  private known = $state.raw(knownAt([]))
  private readonly relay = new LiveRelay((kind, what) => this.say(kind, what))
  private readonly mirrors = new Mirrors({
    say: (kind, what) => this.say(kind, what),
    ask: (what, args) => this.ask(what, args),
    who: whoHere,
    scheme: () => theme.current,
  })
  private leaderId: string | null = null
  private beat: ReturnType<typeof setInterval> | undefined
  private say(kind: string, what: Record<string, unknown> = {}) {
    windows.say(kind, { ...what, account: this.accountId })
  }
  private hear(kind: string, listener: (said: Said) => void) {
    return windows.hear(kind, (said) => {
      if (this.accountId && said.account === this.accountId) listener(said)
    })
  }
  private leaderIs(id: unknown) {
    if (typeof id !== 'string' || this.engine) return
    this.leaderId = id
    this.beat ??= setInterval(() => this.lookedAt(true), RETRY_MOST)
  }
  private noLeader() {
    this.leaderId = null
    clearInterval(this.beat)
    this.beat = undefined
    this.unanswered()
    this.mirrors.clear()
  }
  private unanswered() {
    for (const answer of [...this.asked.values()]) answer(null)
  }
  private lookedAt(beat: boolean) {
    if (!this.engine && this.leaderId && document.visibilityState !== 'hidden') {
      this.mirrors.unjoined()
      this.say('sync-kick', { beat })
    }
  }
  private readonly hearings: (() => void)[] = []
  private readonly asked = new Map<string, (value: unknown) => void>()
  private taking: Promise<unknown> = Promise.resolve()
  private readonly parts = new Map<string, (value: unknown) => void>()
  private readonly alive = new Map<string, () => void>()
  private ask(
    what: string,
    args: Record<string, unknown>,
    part?: (value: unknown) => void,
    most = ASK_LONGEST,
  ): Promise<unknown> {
    if (!this.leaderId) return Promise.resolve(null)
    return new Promise((resolve) => {
      const id = crypto.randomUUID()
      let timer: ReturnType<typeof setTimeout> | undefined
      const done = (value: unknown) => {
        clearTimeout(timer)
        clearTimeout(longest)
        this.asked.delete(id)
        this.parts.delete(id)
        this.alive.delete(id)
        resolve(value)
      }
      const wait = () => {
        clearTimeout(timer)
        timer = setTimeout(() => done(null), ASKS_AT_MOST)
      }
      wait()
      const longest = setTimeout(() => done(null), most)
      this.asked.set(id, done)
      this.alive.set(id, wait)
      if (part) {
        this.parts.set(id, (value) => {
          wait()
          part(value)
        })
      }
      this.say('sync-ask', { id, what, args })
    })
  }
  private hearsWrites(): () => void {
    const hearing = {
      there: async (path: string) => (await onDisk(path)) === 'there',
      made: (path: string) => workspace().fileCame(path, 'file', null),
      wrote: (path: string) => void this.wrote(path),
      changed: (path: string) => this.changed(path),
    }
    return workspace().hearWrites(hearing)
  }
  async changed(path: string): Promise<void> {
    const engine = this.mine
    if (!engine) return this.owe(`changed:${path}`, { kind: 'changed', path })
    if (!engine.placed(path)) return
    await engine.foreign(path).catch((error: unknown) => failed(`changed ${path}`, error))
    this.push({ paths: [path] })
  }
  private hearLeader() {
    if (!isNative()) holdThisWindow()
    if (this.hearings.length) return
    if (!isDesktop()) this.hearings.push(this.hearsWrites())
    if (typeof window !== 'undefined') {
      const back = () => this.lookedAt(false)
      window.addEventListener('focus', back)
      window.addEventListener('online', back)
      document.addEventListener('visibilitychange', back)
      this.hearings.push(() => {
        window.removeEventListener('focus', back)
        window.removeEventListener('online', back)
        document.removeEventListener('visibilitychange', back)
      })
    }
    this.hearings.push(
      windows.hear('bye', (said) => {
        if (said.from === this.leaderId) this.noLeader()
      }),
      this.hear('sync-leader', (said) => {
        this.leaderIs(said.from)
        this.say('sync-hello')
        this.unanswered()
        this.mirrors.restart()
      }),
      this.hear('live-down', (said) => {
        if (!this.engine) this.mirrors.heard(said)
      }),
      this.hear('live-free', (said) => {
        if (!this.engine && typeof said.id === 'string') this.mirrors.free(said.id)
      }),
      this.hear('live-again', (said) => {
        if (!this.engine && typeof said.id === 'string') this.mirrors.again(said.id)
      }),
      this.hear('live-hello', (said) => {
        if (!this.engine) this.mirrors.hello(said.id)
      }),
      this.followMirrored(),
      this.hear('sync-said', (said) => {
        if (said.to === windows.me && typeof said.id === 'string') {
          this.asked.get(said.id)?.(said.value)
        }
      }),
      this.hear('sync-part', (said) => {
        if (said.to === windows.me && typeof said.id === 'string') {
          this.parts.get(said.id)?.(said.value)
        }
      }),
      this.hear('sync-alive', (said) => {
        if (said.to === windows.me && typeof said.id === 'string') this.alive.get(said.id)?.()
      }),
      this.hear('sync-light', (said) => {
        if (this.engine) return
        this.leaderIs(said.from)
        this.status = said.status as Light
        this.lastError = (said.lastError as string | null) ?? null
        this.lastSyncedAt = (said.lastSyncedAt as number | null) ?? null
      }),
      this.hear('sync-away', (said) => {
        if (this.engine) return
        this.leaderIs(said.from)
        this.heardAway(said.files)
      }),
      this.hear('sync-rows', (said) => {
        if (this.engine) return
        this.leaderIs(said.from)
        this.seen = said.rows as Rows
        this.seenAt = new Map(
          this.seen.notes.map(({ path, id, version, hash }) => [pathKey(path), { id, version, hash }]),
        )
        this.known = knownAt([...(this.seen.away ?? []), ...this.seen.notes])
        this.mirrors.unjoined()
      }),
    )
    this.say('sync-hello')
  }
  private async tookOver(engine: Engine) {
    this.noLeader()
    this.stops.push(
      this.hear('live-want', (said) => {
        const ids = idsIn(said.ids)
        const meeting = idsIn(said.meeting)
        if (typeof said.from === 'string' && this.relay.want(said.from, ids, meeting)) this.rebind()
      }),
      this.hear('live-up', (said) => {
        if (typeof said.from === 'string') this.relay.up(said.from, said)
      }),
      this.hear('live-saves', (said) => engine.saves(String(said.id))),
      windows.hear('bye', (said) => {
        if (typeof said.from === 'string' && this.relay.gone(said.from)) this.rebind()
      }),
      () => this.relay.stop(),
      engine.on('file', ({ id, text }) => this.relay.fileHolds(id, text)),
      engine.on('free', ({ id }) => {
        this.mirrors.free(id)
        this.say('live-free', { id })
      }),
      this.hear('sync-owed', () => void this.settleOwed(engine)),
      this.hear('sync-kick', (said) => {
        if (said.beat !== true || hub.state !== 'open') this.kick(whereSaid(said))
      }),
      this.hear('sync-mergeable', (said) => {
        if (typeof said.path === 'string') this.mergeables.add(said.path)
      }),
      this.hear('sync-ask', (said) => this.heardAsk(said)),
      this.hear('sync-hello', () => {
        this.sayAll()
        if (!isNative() && engine.core.world.lazy) this.kick('everywhere')
      }),
      $effect.root(() => {
        $effect(() => {
          const said = this.light()
          untrack(() => this.say('sync-light', said))
        })
      }),
    )
    this.say('sync-leader')
    this.sayAll()
    await this.settleOwed(engine)
  }
  private heardAsk(said: Said) {
    const beat = setInterval(() => {
      this.say('sync-alive', { id: said.id, to: said.from })
    }, ASK_ALIVE_EVERY)
    const answer = async () => {
      try {
        this.say('sync-said', {
          id: said.id,
          to: said.from,
          value: await this.answering(said).catch(() => null),
        })
      } finally {
        clearInterval(beat)
      }
    }
    if (['search-away', 'fetch-many', 'live-file', 'live-hand', 'hold', 'missing'].includes(String(said.what)))
      void answer()
    else this.inTurn(answer)
  }
  private inTurn(run: () => Promise<void>) {
    this.taking = this.taking.then(run).catch((error: unknown) => failed("another window's", error))
  }
  private owing: Promise<unknown> = Promise.resolve()
  private tellOwed() {
    if (this.current) void this.settleOwed(this.current)
    else this.say('sync-owed')
  }
  private owe(key: string, what: Owing, begins = false): Promise<void> {
    const who = this.holderNow() ?? this.accountId
    if (who === null) return Promise.resolve()
    const told = oweTogether([
      acting.owing(who, key, () => (begins ? what : undefined)),
      owedSync.owing(who, key, () => (begins ? undefined : what)),
    ])
      .then(() => this.tellOwed())
      .catch((error: unknown) => log('error', `sync: not kept for the window that syncs - ${String(error)}`))
    this.owing = Promise.all([this.owing, told])
    writing(told)
    return told
  }
  private settleOwed(engine: Engine): Promise<unknown> {
    const who = this.accountId
    this.inTurn(async () => {
      if (who === null) return
      for (const one of await owedBy(who)) {
        if (this.current !== engine) return
        await this.took(engine, one).catch((error: unknown) => failed("another window's", error))
      }
    })
    return this.taking
  }
  private async took(engine: Engine, one: OwedRow<Owing>): Promise<void> {
    const [path] = one.by[0] === 'sync-act' ? leaves(one.value) : []
    const stayed = path !== undefined && (await engine.placed(path)?.space.disk.there(path, true))
    if (!stayed) await takeOwed(engine, one.value, (op) => this.heardOf(engine, op))
    await owedSync.paid([one])
    if (one.value.kind === 'wrote') this.saved(one.value.path)
    else this.push(one.value.kind === 'op' ? whereOf(one.value.op) : { paths: [one.value.path] })
  }
  private async answering(said: Said): Promise<unknown> {
    const args = (said.args ?? {}) as { path?: string; paths?: string[]; root?: string; key?: string; id?: string }
    if (said.what === 'pass') {
      const moved = await this.passNow()
      this.sayRows()
      return moved
    }
    if (said.what === 'missing') return await this.missing()
    if (said.what === 'unsent') {
      const engine = this.current
      if (!engine) return false
      const roots = ownRoots(this.accountId)
      return (await this.sentNow(engine, roots)).size < roots.length
    }
    if (said.what === 'leave') {
      const { engine, accountId } = this
      if (!engine || accountId === null) return false
      unawaited(this.leaves(accountId, null, account.ending()))
      return true
    }
    if (said.what === 'hold') return await this.holdsFor(args.key ?? '', args.path ?? '', args.id)
    if (said.what === 'holds') return await this.holds(args.path ?? '')
    if (said.what === 'id-at') return await this.idAt(args.path ?? '')
    if (said.what === 'fetch-away') {
      const engine = this.current
      return engine ? await this.fetchAway(engine, args.path ?? '') : false
    }
    if (said.what === 'fetch-many') {
      const engine = this.current
      return engine ? await this.fetchAway(engine, ...(args.paths ?? [])) : false
    }
    if (said.what === 'search-away') {
      return await searchedAway(said.args, (found) => {
        this.say('sync-part', { id: said.id, to: said.from, value: found })
      })
    }
    if (said.what === 'live-file' && typeof said.from === 'string') {
      const { id, gen, disk, words } = said.args as Record<string, unknown>
      if (!this.current || typeof id !== 'string' || !this.relay.hears(said.from, id, gen)) return null
      return await this.current.landing(id, textOr(disk), textOr(words))
    }
    if (said.what === 'live-hand') {
      const engine = this.current
      const { id } = said.args as Record<string, unknown>
      const words = wordsIn(said.args)
      return engine && words && typeof id === 'string' ? await this.handed(engine, id, { words: () => words }) : null
    }
    if (said.what === 'live-meet' && typeof said.from === 'string') {
      return await this.liveMeet(said.from, said.args)
    }
    if (said.what === 'folder-chosen') await this.folderChosen(args.root ?? '')
    if (said.what === 'forget') {
      await this.forget(args.root ?? '')
      this.sayRows()
    }
    return null
  }
  private light() {
    return { status: this.status, lastError: this.lastError, lastSyncedAt: this.lastSyncedAt }
  }
  private sayAll() {
    this.sayRows()
    if (this.engine) this.sayAway(this.engine.awayFiles())
    this.say('sync-light', this.light())
  }
  private sayAway(files: readonly AwayFile[]) {
    if (isNative() || windows.alone) return
    this.say('sync-away', {
      files: files.map(({ id, path, size, modified }) => ({ id, path, size, modified })),
    })
  }
  private heardAway(said: unknown) {
    if (!Array.isArray(said)) return
    const files = (said as unknown[]).filter(isAway)
    const had = keptAway.all().length
    const back = keptAway.keep(files, async (path = '', ...more) => {
      const said = more.length ? this.ask('fetch-many', { paths: [path, ...more] }) : this.ask('fetch-away', { path })
      return (await said) === true
    })
    keptAway.answeredBy(new Map(), async (root, query, terms, limit, onFound, excluded) => {
      let told = 0
      const found = await this.ask('search-away', { root, query, terms, limit, excluded }, (one) => {
        told += 1
        onFound(one as Found)
      })
      if (!Array.isArray(found)) return 'unread'
      for (const one of found.slice(told)) onFound(one as Found)
      const last: unknown = found.at(-1)
      return isRecord(last) && isEnded(last.ended) ? last.ended : 'unread'
    })
    if (back.length || files.length !== had) this.treeStale()
    for (const path of back) void workspace().arrived(path)
  }
  private sayRows() {
    const engine = this.engine
    if (!engine || windows.alone) return
    const rows: Rows & { away: Row[] } = { spaces: [], notes: [], away: [] }
    for (const space of engine.core.spaces.values()) {
      const { root, role } = space.row
      rows.spaces.push({ id: space.id, root, role, done: engine.core.firsts.has(space.id), gone: space.folderGone })
      for (const entry of space.entries.values()) {
        if (entry.seq === null || !space.isLive(entry.id)) continue
        const listed = space.keepsFew && holdsDocument(entry.kind) ? space.paths().get(entry.id) : undefined
        const path = entry.local_path || listed
        if (!path) continue
        rows[entry.local_path ? 'notes' : 'away'].push({
          path: joinPath(space.row.root, path),
          id: entry.id,
          version: engine.core.numbers.get(entry.id)?.seq ?? 0,
          hash: entry.written_hash ?? '',
        })
      }
    }
    this.say('sync-rows', { rows })
  }
  joinedOf(note: LiveNote): Joined | Apart | null {
    const bound = this.bound.get(note.key)
    const engine = bound?.engine ?? this.engine
    if (!engine) {
      const seen = note.path !== null && this.leaderId ? this.seenAt.get(pathKey(note.path)) : undefined
      return this.mirrors.joined(note) ?? (seen ? this.mirrors.away(seen.id, note) : null)
    }
    const id = note.path === null ? undefined : engine.entryAt(note.path)?.id
    if (id === undefined) return null
    if (bound?.id === id) {
      if (bound.bound()) return { free: this.mirrors.freed(id), landing: (...file) => engine.landing(id, ...file) }
      if (bound.waits()) return this.mirrors.waiting(id, note, () => engine.saves(id))
    }
    if (!engine.joins(id)) return null
    return this.mirrors.apart(id, () => this.handed(engine, id, handOf(note, engine, id)))
  }
  private async handed(engine: Engine, id: string, hand: Hand): Promise<Handed> {
    await this.binding
    return this.current === engine ? handed(engine, id, hand) : 'none'
  }
  private followOpen(): () => void {
    return $effect.root(() => {
      $effect(() => {
        const open = workspace().openNotes
        untrack(() => this.rebind(open))
      })
    })
  }
  private followSpaces(): () => void {
    const roots = () => workspace().spaces.map((space) => space.root)
    let known = roots()
    return $effect.root(() => {
      $effect(() => {
        const now = roots()
        if (now.some((root) => !known.includes(root))) untrack(() => this.nudge('everywhere'))
        known = now
      })
    })
  }
  private followHub(): () => void {
    return $effect.root(() => {
      const open = $derived(hub.state === 'open')
      $effect(() => {
        if (!open) untrack(() => this.cadence.wait(NUDGE))
      })
    })
  }
  private followMirrored(): () => void {
    return $effect.root(() => {
      $effect(() => {
        const open = workspace().openNotes
        const seen = this.seenAt
        const surfaces = rooms.surfaces
        untrack(() => {
          if (!this.engine) this.mirrors.follow(open, (path) => seen.get(pathKey(path))?.id ?? null, surfaces)
        })
      })
    })
  }
  private liveOf(engine: Engine, id: string): Y.Doc | null {
    return engine.core.pinned.has(id) ? (engine.core.docs.get(id)?.live ?? null) : null
  }
  private async liveMeet(from: string, args: unknown): Promise<unknown> {
    const engine = this.current
    const { id, plane } = (args ?? {}) as Record<string, unknown>
    if (!engine || typeof id !== 'string') return null
    const shape = shapeOf(engine.core.entry(id)?.kind ?? '')
    if (shape !== (plane === true ? 'plane' : 'words')) return null
    const words = wordsIn(args)
    if (shape === 'words' && !words) return null
    if (this.relay.meeting(from, id)) this.rebind()
    await this.binding
    const doc = engine.core.docs.get(id)
    if (this.current !== engine || !doc?.live || !engine.core.pinned.has(id) || !engine.joins(id)) return null
    const met = words ? await meetWords(engine, id, doc, { words: () => words }) : 'joined'
    if (met !== 'joined') return met
    this.relay.follow((one) => this.liveOf(engine, one))
    const live = this.liveOf(engine, id)
    const gen = this.relay.genOf(id)
    return gen === null || !live ? null : { gen, whole: Y.encodeStateAsUpdate(live) }
  }
  private async relayHold(
    engine: Engine,
    id: string,
    holds: () => boolean,
    again: () => void,
  ): Promise<(() => void) | null> {
    const doc = await engine.hold(id)
    if (!doc?.live || !holds()) return null
    const replaced = () => again()
    doc.replaced = replaced
    return () => {
      if (doc.replaced === replaced) doc.replaced = null
      void engine.letGo(id)
    }
  }
  private rebind(open = workspace().openNotes) {
    this.binding = this.binding.then(() => this.bindNow(open)).catch(() => undefined)
  }
  private async bindNow(open: ReturnType<typeof workspace>['openNotes']) {
    const { engine } = this
    if (!engine) return
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- built and thrown away within this call
    const wanted = new Map<string, { id: string; on: On }>()
    for (const one of open) {
      if (!one.path) continue
      const note = one.note
      const surface = rooms.planes.get(one.key)
      const entry = engine.entryAt(one.path)
      const joins = entry && joinsAs(note.kind, entry.kind)
      if (entry && engine.core.hasDoc(entry.id) && joins === null) this.mismatched(one.key, one.path)
      const drawn = joins === 'surface' && surface ? { note, surface } : null
      const on: On | null = joins === 'views' && inWords(note) ? { note } : drawn
      if (on && entry && engine.joins(entry.id)) wanted.set(one.key, { id: entry.id, on })
      else
        this.outside(
          one.key,
          one.path,
          !engine.placed(one.path)
            ? 'no synced space holds it'
            : !entry
              ? 'the space holds no entry there'
              : !engine.joins(entry.id)
                ? 'its words are not here yet'
                : 'it opens as another kind',
        )
    }
    const own = new Set([...wanted.values()].map((one) => one.id))
    for (const id of this.relay.ids()) {
      if (!own.has(id) && engine.joins(id) && relayable(engine.core.entry(id)?.kind))
        wanted.set(`${RELAY}${id}`, { id, on: { relay: true } })
    }
    for (const [key, one] of this.bound) {
      if (wanted.get(key)?.id === one.id && stands(engine, one)) continue
      rooms.letGo(key)
      one.part()
      this.bound.delete(key)
    }
    for (const [key, one] of wanted) {
      if (this.bound.has(key)) {
        if (!rooms.has(key)) this.enter(engine, key, one.id, one.on)
        continue
      }
      const holds = () => this.current === engine
      const again = () => {
        if (!this.bound.has(key)) return
        rooms.letGo(key)
        this.enter(engine, key, one.id, one.on)
        this.relay.follow((id) => this.liveOf(engine, id))
      }
      const attaching: Promise<(() => void) | Attached | PlaneJoin | null> =
        'relay' in one.on
          ? this.relayHold(engine, one.id, holds, again)
          : one.on.surface
            ? attachPlane(engine, one.id, one.on.note, one.on.surface, holds, again)
            : attach(engine, one.id, one.on.note, holds, again, () => {
                rooms.shown(key)
                this.mirrors.free(one.id)
              })
      const joined = await attaching.catch((error: unknown) => {
        this.outside(key, engine.core.entry(one.id)?.local_path ?? one.id, `it did not attach: ${String(error)}`)
        return null
      })
      if (!joined) unawaited(engine.letGo(one.id).catch(() => undefined))
      const part = typeof joined === 'function' ? joined : joined?.part
      if (this.current !== engine) {
        part?.()
        return
      }
      if (!joined || !part) continue
      const { on } = one
      this.bound.set(key, {
        engine,
        id: one.id,
        part,
        plane: typeof joined === 'function' ? null : joined,
        bound: 'bound' in joined ? joined.bound : () => !('surface' in on) || rooms.planes.get(key) === on.surface,
        waits: 'waits' in joined ? joined.waits : () => false,
      })
      this.enter(engine, key, one.id, one.on)
    }
    this.relay.roomsHeld(new Set([...this.bound].flatMap(([key, one]) => (rooms.has(key) ? [one.id] : []))))
    this.relay.follow((id) => this.liveOf(engine, id))
  }
  private readonly told = new Set<string>()
  private mismatched(key: string, path: string) {
    if (this.told.has(key)) return
    this.told.add(key)
    log('warn', `sync2: ${path} is open as another kind than it syncs as`)
    unsynced.show(path.split(/[\\/]/).pop() ?? path)
  }
  private readonly said = new Map<string, string>()
  private outside(key: string, path: string, why: string) {
    if (this.said.get(key) === why) return
    this.said.set(key, why)
    log('info', `live: ${path.split(/[\\/]/).pop() ?? path} stays out of its room - ${why} (${path})`)
  }
  private enter(engine: Engine, key: string, id: string, on: On) {
    const core = engine.core
    const doc = core.docs.get(id)
    const entry = core.entry(id)
    const space = core.spaceOf(id)
    const why = !doc?.live
      ? 'its words are not open'
      : entry?.seq == null || !space
        ? 'the account does not hold it yet'
        : core.isHeld(id)
          ? 'it waits for an answer'
          : doc.epoch < (core.epochs.get(id) ?? doc.epoch)
            ? 'it waits for a newer start'
            : account.signIn
              ? null
              : 'nobody is signed in'
    if (why !== null || !doc?.live || !space) {
      this.outside(key, entry?.local_path ?? id, why ?? 'its words are not open')
      return
    }
    this.said.delete(key)
    const room = rooms.carry(key, {
      noteId: id,
      on,
      holds: () => this.bound.get(key)?.bound() ?? true,
      gone: () => this.kick({ space: space.id }),
      carrying: {
        doc: doc.live,
        device: core.device,
        pending: () => doc.hasPending,
        confirmedSv: () => doc.confirmedSv(),
        met: (update, _holds, reads) => engine.meet(id, Y.convertUpdateFormatV1ToV2(update), reads),
        acked: (seq, sv, gone) => void engine.acked(id, seq, sv, gone),
        isOn: (epoch) => {
          core.epochs.set(id, epoch)
          return epoch === doc.epoch
        },
        live: (on) => {
          doc.sendsEach(on)
          if (on) core.carried.add(id)
          else core.carried.delete(id)
        },
      },
    })
    void room.then(
      (entered) => {
        const plane = this.bound.get(key)?.plane
        if (plane && entered?.hand) plane.hand = entered.hand
        if (entered?.awareness && this.current === engine) {
          this.relay.roomCame(id, entered.awareness)
          this.relay.follow((one) => this.liveOf(engine, one))
        }
      },
      () => undefined,
    )
  }
}
const padOf = (engine: Engine): string | undefined => [...engine.core.spaces.keys()].find(isPad)
interface Rows {
  spaces: { id: string; root: string; role: string | null; done: boolean; gone: boolean }[]
  notes: Row[]
  away?: Row[]
}
interface Row {
  path: string
  id: string
  version: number
  hash: string
}
function knownAt(rows: readonly Row[]): Map<string, Row> {
  return new Map(rows.map((one) => [pathKey(one.path), one]))
}
function rowsIn(known: Map<string, Row>, path: string): Row[] {
  const at = `${pathKey(path)}/`
  return [...known].flatMap(([key, one]) => (`${key}/`.startsWith(at) ? [one] : []))
}
function spaceRooted<T extends { row: { root: string } }>(
  spaces: Iterable<T>,
  root: string | null | undefined,
): T | undefined {
  for (const space of spaces) if (samePath(space.row.root, root)) return space
  return undefined
}
function whereOf(op: SyncFileOp): SyncWhere {
  if (op.kind === 'space') return 'everywhere'
  return { paths: op.op === 'moved' ? [op.from, op.to] : [op.path] }
}
function whereSaid({ space, paths }: Said): SyncWhere {
  if (typeof space === 'string') return { space }
  return Array.isArray(paths) ? { paths: paths.filter((one) => typeof one === 'string') } : 'everywhere'
}
const textOr = (value: unknown): string | null => (typeof value === 'string' ? value : null)
function idsIn(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((one): one is string => typeof one === 'string') : []
}
function withoutKey(op: SyncFileOp): SyncFileOp {
  if (op.op !== 'created') return op
  const said = { ...op }
  delete said.key
  return said
}
function signedIn(): boolean {
  return account.user !== null
}
type On = { note: InWords<LiveNote>; surface?: never } | { note: LiveNote; surface: PlaneSurface } | { relay: true }
const RELAY = 'relay:'
function wordsIn(args: unknown): Words | null {
  const { mine, base, asked } = (args ?? {}) as Record<string, unknown>
  if (typeof mine !== 'string' || typeof base !== 'string') return null
  return { mine, base: { base, asked: typeof asked === 'string' ? asked : null } }
}
function stands(engine: Engine, one: { id: string; bound: () => boolean }): boolean {
  return one.bound() || engine.core.isHeld(one.id)
}
function relayable(kind: string | undefined): boolean {
  const shape = shapeOf(kind ?? '')
  return shape === 'words' || shape === 'plane'
}
function unreachable(error: unknown): boolean {
  return error instanceof ApiError ? passing(error.status) : error instanceof TypeError
}
export type IdAt = { id: string; own: boolean } | { none: 'not-running' | 'outside' | 'untaken' }
export function idIn(engine: Engine, path: string, paired: boolean): IdAt {
  const placed = engine.placed(path)
  if (!placed) return { none: paired ? 'outside' : 'not-running' }
  const entry = engine.entryAt(path)
  if (!entry) return { none: 'untaken' }
  const role = placed.space.row.role
  return { id: entry.id, own: role === null || role === 'owner' }
}
interface HeldAt {
  at: string | null
  kind: 'file' | 'folder'
}
const isHeldAt = (value: unknown): value is HeldAt =>
  isRecord(value) &&
  (value.at === null || typeof value.at === 'string') &&
  (value.kind === 'file' || value.kind === 'folder')
function isIdAt(value: unknown): value is IdAt {
  if (!isRecord(value)) return false
  if (typeof value.id === 'string') return typeof value.own === 'boolean'
  return value.none === 'not-running' || value.none === 'outside' || value.none === 'untaken'
}
export const runner = new Runner()
owes('last', () => runner.flushing())
owes('end', () => runner.parting())
const SENDING_ROUNDS = 4
async function searchedAway(
  args: unknown,
  part: (found: Found) => void,
): Promise<(Found & { ended?: Ended })[] | null> {
  const asked = (args ?? {}) as {
    root?: string
    query?: Query
    terms?: string[]
    limit?: number
    excluded?: string[]
  }
  if (!asked.query || typeof asked.root !== 'string') return []
  const found: Found[] = []
  const ended = await keptAway.search(
    asked.root,
    asked.query,
    asked.terms ?? [],
    asked.limit ?? 0,
    (one) => {
      found.push(one)
      part(one)
    },
    asked.excluded ?? [],
  )
  return ended === 'unread' ? null : [...found, { hits: [], loose: [], ended }]
}
function isAway(value: unknown): value is { id: string; path: string; size: number; modified: number } {
  if (typeof value !== 'object' || value === null) return false
  const one = value as Record<string, unknown>
  return (
    typeof one.id === 'string' &&
    typeof one.path === 'string' &&
    typeof one.size === 'number' &&
    typeof one.modified === 'number'
  )
}
function signInOf(id: string): () => SyncSignIn | null {
  return () => (runner.holderNow() === id ? account.signIn : null)
}
account.forgetWithSession((how) => {
  const id = runner.accountNow
  return id ? runner.signedOut(id, how === 'deleted') : undefined
})
account.leavesThrough((end) => runner.signOut(end))
function pageNotes(engine: Engine): Carried[] {
  const out: Carried[] = []
  for (const space of engine.core.spaces.values()) {
    const writes = space.row.role !== 'read'
    for (const entry of space.entries.values()) {
      if (entry.kind !== 'pages' || entry.deleted || entry.seq === null || !entry.local_path) continue
      if (!space.isLive(entry.id)) continue
      out.push({
        path: joinPath(space.row.root, entry.local_path),
        id: entry.id,
        writes,
        space: space.id,
      })
    }
  }
  return out
}
providePort('writes.arrived', {
  now: writeArrivedOver,
})
