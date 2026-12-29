import { type Plant, ReferenceAccount, type Seeded } from './account'
import {
  type AccountAdapter,
  type AccountView,
  type Action,
  type Answer,
  type Classification,
  type DeviceAdapter,
  type EntryView,
  type Link,
  pathsIn,
  picked,
  type Pick,
  type Route,
  type View,
} from './adapters'
import { judge, type Ledger, ledger, markersIn } from './checks'
import { CALM, Clock, type Faults, Network } from './network'
import { Random } from './random'
import { hash32 } from '../../src/seed'
import { opsRequestOf, opsResponseOf, pushRequestOf, unframe } from '../../src/wire'

export type Step =
  | { t: 'act'; device: number; action: Action }
  | { t: 'pass'; device: number }
  | { t: 'offline'; device: number }
  | { t: 'online'; device: number }
  | { t: 'quit'; device: number }
  | { t: 'crash'; device: number }
  | { t: 'launch'; device: number }
  | { t: 'answer'; device: number; choice: Answer }
  | { t: 'wait'; ticks: number }
  | { t: 'lose'; device: number }
  | { t: 'sign-out'; device: number }
  | { t: 'rest' }
export interface Options {
  seed: number
  devices?: number
  steps?: number
  script?: readonly Step[]
  faults?: Faults
  plant?: Plant
  seeded?: readonly Seeded[]
  account?: (clock: Clock, seeded: readonly Seeded[]) => AccountAdapter
  device: (id: string, clock: Clock, random: Random, seeded: readonly Seeded[]) => DeviceAdapter
  watch?: string
  mix?: 'words' | Crowd
  keyed?: boolean
  acts?: readonly Action['t'][]
}
export type Walk = Omit<Options, 'device'>
export type Crowd = 'tree' | 'order' | 'web' | 'bin'
const BINNED: readonly Step[] = [
  { t: 'act', device: 0, action: { t: 'mkdir', folder: null, name: 'Work' } },
  { t: 'pass', device: 0 },
  { t: 'wait', ticks: 40 },
  { t: 'pass', device: 1 },
  { t: 'wait', ticks: 40 },
  { t: 'act', device: 0, action: { t: 'create', folder: 0, name: 'Notes.md', words: 'mk7001z' } },
  { t: 'act', device: 0, action: { t: 'delete', target: 0 } },
  { t: 'pass', device: 0 },
  { t: 'wait', ticks: 40 },
  { t: 'act', device: 1, action: { t: 'rename', target: 0, name: 'Old' } },
  { t: 'pass', device: 1 },
  { t: 'wait', ticks: 40 },
  { t: 'pass', device: 0 },
  { t: 'wait', ticks: 40 },
]
export function crowded(seed: number, mix: Crowd): Walk {
  if (mix === 'bin') return { seed, mix: 'tree', devices: 4, steps: 60, script: BINNED }
  return { seed, mix, devices: 3 + (seed % 6), steps: 80 }
}
export interface Report {
  seed: number
  failures: string[]
  trace: string[]
  account: AccountView
  classified: number
  held: number
  twins: number
}
export const ROUGH: Faults = { drop: 0.08, duplicate: 0.08, lostReply: 0.08, delay: [1, 25] }
const NAMES = ['Untitled.md', 'untitled.md', 'Plan.md', 'Notes.md', 'Café.md', 'café.md']
const WEB_NAMES = ['Site.url', 'site.url', 'Bank.url', 'Plan.md']
const FOLDERS = ['Work', 'work', 'Old']
const DAY = '2026-09-30.md'
const COPIED = 'milk eggs bread'
const FILLER = ['the', 'plan', 'we', 'ship', 'on', 'monday', 'after', 'review', 'milk', 'eggs']
export const SEEDED: readonly Seeded[] = [
  { id: 'n1', name: 'Plan.md', text: 'We ship on Monday after the review.\n\n- milk\n- eggs\n' },
  { id: 'n2', name: 'Ideas.md', text: '# Ideas\n\nA long paragraph about what comes next.\n' },
]
function person(device: string): string {
  return Number(device.slice(1)) % 2 ? 'odd' : 'even'
}
async function drain() {
  for (let turn = 0; turn < 64; turn++) await Promise.resolve()
}
const allDone = () => new Promise<void>((resolve) => setImmediate(resolve))
function asked(live: readonly EntryView[], pick: Pick): string[] {
  const target = picked(live, pick, ({ id }) => pathsIn(live)(id))
  if (!target) return []
  const parents = new Map(live.map((entry) => [entry.id, entry.parent]))
  const inside = (id: string): boolean => {
    const seen = new Set<string>()
    for (let at: string | null = id; at !== null && !seen.has(at); at = parents.get(at) ?? null) {
      if (at === target.id) return true
      seen.add(at)
    }
    return false
  }
  return live.filter((entry) => inside(entry.id)).map((entry) => entry.id)
}
export class Run {
  readonly clock = new Clock()
  readonly random: Random
  readonly network: Network
  readonly account: AccountAdapter
  readonly devices: DeviceAdapter[]
  readonly book: Ledger
  readonly trace: string[] = []
  private readonly classifications: Classification[] = []
  private readonly passes = new Set<Promise<void>>()
  private readonly beforeCrash = new Map<number, Set<string>>()
  private counter = 0
  private creates = 0
  private sent = 0
  private turn = 0
  private readonly losing = new Set<string>()
  constructor(private readonly options: Options) {
    this.random = new Random(options.seed)
    this.network = new Network(this.random, this.clock, options.faults ?? ROUGH, options.keyed)
    const seeded = options.seeded ?? SEEDED
    this.account = options.account
      ? options.account(this.clock, seeded)
      : new ReferenceAccount(this.clock, seeded, options.plant ?? null, options.mix === 'web' ? person : undefined)
    this.devices = Array.from({ length: options.devices ?? 3 }, (_, index) => {
      const id = `d${String(index)}`
      const stream = new Random(this.random.int(2 ** 31))
      return options.device(id, this.clock, stream, seeded)
    })
    this.account.told = (hears) => {
      for (const one of this.devices) if (hears(one.id) && !this.network.isOffline(one.id)) one.poked?.()
    }
    this.book = ledger(seeded.map((note) => note.id))
    for (const { id, name } of seeded) this.book.named.set(id, name)
    for (const note of seeded) for (const marker of markersIn(note.text)) this.book.typed.add(marker)
  }
  private link(device: DeviceAdapter): Link {
    const key = [this.options.seed, this.turn, device.id]
    let asked = 0
    return (route, body) => {
      const random = this.options.keyed ? new Random(hash32(...key, route, ++asked)) : undefined
      const carried = carries(route, body)
      if (carried) this.sent += 1
      const lose = carried && route === 'ops' && this.losing.delete(device.id)
      const joining = route === 'ops' ? joiningCreates(body) : null
      return this.network.request(
        device.id,
        async () => {
          const reply = await this.account.handle(device.id, route, body)
          for (const result of joining ? (opsResponseOf(unframe(reply))?.results ?? []) : []) {
            const id = joining?.get(result.op)
            if ('merged' in result && id !== undefined) this.book.joined.set(id, result.merged)
          }
          this.unrenamed(route, body, reply)
          return reply
        },
        lose,
        random,
      )
    }
  }
  private unrenamed(route: Route, body: Uint8Array, reply: Uint8Array) {
    const asked = route === 'ops' ? (opsRequestOf(unframe(body))?.ops ?? []) : []
    const gone = new Set(
      (asked.length ? (opsResponseOf(unframe(reply))?.results ?? []) : []).flatMap((one) =>
        'refused' in one && one.refused === 'gone' ? [one.op] : [],
      ),
    )
    for (const { op, t, id } of asked) {
      if (gone.has(op) && (t === 'rename' || t === 'move') && this.book.deleted.has(id)) this.book.unrenamed.add(id)
    }
  }
  private words(): string {
    this.counter += 1
    const filler = Array.from({ length: this.random.between(0, 4) }, () => this.random.pick(FILLER) ?? 'the')
    const at = this.random.int(filler.length + 1)
    filler.splice(at, 0, `mk${String(this.counter)}z`)
    return filler.join(' ')
  }
  private readonly trash = new Map<number, string[]>()
  private kinds(): [Action['t'], number][] {
    const { acts } = this.options
    return this.mixed().filter(([kind]) => !acts || acts.includes(kind))
  }
  private mixed(): [Action['t'], number][] {
    if (this.options.mix === 'order') {
      return [
        ['type', 8],
        ['create', 12],
        ['mkdir', 6],
        ['rename', 8],
        ['move', 10],
        ['delete', 6],
        ['restore', 4],
        ['place', 26],
        ['save', 6],
      ]
    }
    if (this.options.mix === 'tree' || this.options.mix === 'web') {
      return [
        ['type', this.options.mix === 'tree' ? 12 : 0],
        ['create', 10],
        ['mkdir', 8],
        ['rename', 12],
        ['move', 18],
        ['delete', 10],
        ['restore', 8],
        ['save', 6],
      ]
    }
    return [
      ['type', 30],
      ['cut', 6],
      ['drop-paragraph', 3],
      ['create', 8],
      ['mkdir', 3],
      ['rename', 6],
      ['move', 4],
      ['delete', 4],
      ['append-day', 6],
      ['edit-file', 5],
      ['save', 10],
    ]
  }
  private action(device: number): Action {
    const r = this.random
    const names = this.options.mix === 'web' ? WEB_NAMES : NAMES
    const pick = () => r.next()
    const kind = r.weighted<Action['t']>(this.kinds())
    switch (kind) {
      case 'type':
        return { t: 'type', note: pick(), at: pick(), words: this.words() }
      case 'cut':
        return { t: 'cut', note: pick(), at: pick(), length: r.between(1, 30) }
      case 'drop-paragraph':
        return { t: 'drop-paragraph', note: pick(), at: pick() }
      case 'create': {
        const create: Action = {
          t: 'create',
          folder: r.chance(0.3) ? pick() : null,
          name: r.pick(names) ?? 'Untitled.md',
          words: this.words(),
        }
        this.creates += 1
        if (this.creates % 5 === 0) create.words = COPIED
        return create
      }
      case 'mkdir':
        return {
          t: 'mkdir',
          folder: r.chance(0.3) ? pick() : null,
          name: r.pick(FOLDERS) ?? 'Work',
        }
      case 'rename':
        return { t: 'rename', target: pick(), name: r.pick([...names, ...FOLDERS]) ?? 'Plan.md' }
      case 'move':
        return { t: 'move', target: pick(), folder: r.chance(0.4) ? null : pick() }
      case 'delete':
        return { t: 'delete', target: pick() }
      case 'restore': {
        const trash = this.trash.get(device) ?? []
        const id = trash[r.int(Math.max(trash.length, 1))]
        return id === undefined ? { t: 'save' } : { t: 'restore', id }
      }
      case 'place':
        return { t: 'place', target: pick(), at: pick() }
      case 'append-day':
        return { t: 'append-day', name: DAY, words: this.words() }
      case 'edit-file':
        return {
          t: 'edit-file',
          note: pick(),
          at: pick(),
          words: this.words(),
          cut: r.between(0, 20),
        }
      case 'save':
        return { t: 'save' }
    }
  }
  drawn(): Step {
    const r = this.random
    const device = r.int(this.devices.length)
    const one = this.devices[device]
    if (one && !one.running) return r.chance(0.5) ? { t: 'launch', device } : { t: 'wait', ticks: r.between(1, 10) }
    if (one?.held().length)
      return { t: 'answer', device, choice: r.pick(['mine', 'theirs', 'both'] as const) ?? 'mine' }
    return r.weighted<Step>([
      [{ t: 'act', device, action: this.action(device) }, 60],
      [{ t: 'pass', device }, 20],
      [{ t: 'wait', ticks: r.between(1, 30) }, 10],
      [this.network.isOffline(one?.id ?? '') ? { t: 'online', device } : { t: 'offline', device }, 4],
      [{ t: 'crash', device }, 2],
      [{ t: 'quit', device }, 2],
    ])
  }
  private async markersOf(device: DeviceAdapter): Promise<Set<string>> {
    const view = await device.view()
    const texts = [...Object.values(view.texts), ...device.held().map((held) => held.local)]
    return new Set(texts.flatMap(markersIn))
  }
  private async idsOf(device: DeviceAdapter): Promise<Set<string>> {
    return new Set((await device.view()).entries.map((entry) => entry.id))
  }
  private connect(device: DeviceAdapter, online: boolean) {
    const was = !this.network.isOffline(device.id)
    this.network.setOffline(device.id, !online)
    if (online && !was) device.poked?.()
  }
  private startPass(device: DeviceAdapter) {
    const pass = device.pass(this.link(device), true).finally(() => this.passes.delete(pass))
    this.passes.add(pass)
  }
  async step(step: Step, turn = 0) {
    this.turn = turn
    const device = 'device' in step ? this.devices[step.device] : undefined
    this.trace.push(`${String(this.clock.now)} ${JSON.stringify(step)}`)
    switch (step.t) {
      case 'act': {
        if (!device?.running) break
        const before = await this.markersOf(device)
        const { entries: shownBefore, texts, away = [], heard = 0 } = await device.view()
        const listed = Object.fromEntries(away.map((id) => [id, this.account.heldAt?.(id, heard) ?? '']))
        const idsBefore = new Set(shownBefore.map((entry) => entry.id))
        const back = step.action.t === 'restore' ? device.binnedWith(step.action.id) : []
        await device.act(step.action)
        const after = await this.markersOf(device)
        for (const marker of after) if (!before.has(marker)) this.book.typed.add(marker)
        for (const marker of before) if (!after.has(marker)) this.book.retired.add(marker)
        const { entries: shownAfter } = await device.view()
        for (const { id, name } of shownAfter) {
          if (idsBefore.has(id)) continue
          this.book.made.add(id)
          if (!this.book.named.has(id)) this.book.named.set(id, name)
        }
        this.noteTree(step.device, step.action, shownBefore, shownAfter, { ...texts, ...listed }, back)
        break
      }
      case 'answer': {
        const held = device?.held()[0]
        if (!device || !held) break
        const idsBefore = await this.idsOf(device)
        await device.answer(held.id, step.choice)
        for (const id of await this.idsOf(device)) {
          if (idsBefore.has(id)) continue
          this.book.made.add(id)
          this.book.copies.add(id)
        }
        break
      }
      case 'pass':
        if (device?.running) this.startPass(device)
        break
      case 'offline':
      case 'online':
        if (device) this.connect(device, step.t === 'online')
        break
      case 'quit':
        if (device?.running) await device.quit()
        break
      case 'crash':
        if (device?.running) {
          this.beforeCrash.set(step.device, await this.markersOf(device))
          await device.crash()
        }
        break
      case 'launch': {
        if (!device || device.running) break
        await device.launch()
        const before = this.beforeCrash.get(step.device)
        this.beforeCrash.delete(step.device)
        if (before) {
          const after = await this.markersOf(device)
          for (const marker of before) if (!after.has(marker)) this.book.lost.add(marker)
        }
        break
      }
      case 'lose':
        if (device) this.losing.add(device.id)
        break
      case 'sign-out':
        if (device?.running) await device.signOut?.()
        break
      case 'rest': {
        const { faults } = this.network
        this.network.faults = CALM
        await this.still()
        this.network.faults = faults
        break
      }
      case 'wait':
        for (let tick = 0; tick < step.ticks; tick++) await this.tick()
        break
    }
    for (const one of this.devices) this.classifications.push(...one.classified())
    await this.tick()
  }
  private readonly binned = new Map<string, Set<string>>()
  private noteTree(
    device: number,
    action: Action,
    before: readonly EntryView[],
    shownAfter: readonly EntryView[],
    texts: Readonly<Record<string, string>>,
    back: readonly string[],
  ) {
    const after = new Map(shownAfter.map((entry) => [entry.id, entry.parent]))
    const words = (id: string) => `${String(device)} ${id}`
    if (action.t === 'rename') {
      const was = new Map(before.map((entry) => [entry.id, entry.name]))
      const target = picked(before, action.target, ({ id }) => pathsIn(before)(id))?.id
      for (const { id, name } of shownAfter) {
        if (was.get(id) === undefined || (was.get(id) === name && id !== target)) continue
        this.book.renamed.set(id, new Set([...(this.book.renamed.get(id) ?? []), name]))
      }
    }
    if (action.t === 'delete') {
      const gone = before.map((entry) => entry.id).filter((id) => !after.has(id))
      for (const id of [...gone, ...asked(before, action.target)]) {
        this.book.deleted.add(id)
        this.book.deletedLast.add(id)
      }
      this.trash.set(device, [...(this.trash.get(device) ?? []), ...gone])
      for (const id of gone) {
        const held = new Set([...(this.binned.get(words(id)) ?? []), ...markersIn(texts[id] ?? '')])
        this.binned.set(words(id), held)
        for (const marker of held) this.book.retired.add(marker)
      }
    }
    if (action.t === 'restore') {
      const shown = new Set(before.map((entry) => entry.id))
      for (const id of back) {
        if (!shown.has(id)) this.book.restored.add(id)
        this.book.deletedLast.delete(id)
        for (const marker of this.binned.get(words(id)) ?? []) this.book.retired.delete(marker)
      }
      this.trash.set(
        device,
        (this.trash.get(device) ?? []).filter((id) => !back.includes(id)),
      )
    }
  }
  private async tick() {
    this.clock.advance(1)
    await this.network.deliver()
    await (this.options.keyed ? allDone() : drain())
    if (this.options.watch) await this.follow(this.options.watch)
  }
  private followed = ''
  private async follow(marker: string) {
    const where: string[] = []
    const account = await this.account.view()
    for (const [id, text] of Object.entries(account.texts)) {
      if (text.includes(marker)) where.push(`account:${id}=${JSON.stringify(text)}`)
    }
    if (account.versions.some((text) => text.includes(marker))) where.push('account:version')
    for (const device of this.devices) {
      const view = await device.view()
      for (const [id, text] of Object.entries(view.texts)) {
        if (text.includes(marker)) where.push(`${device.id}:${id}`)
      }
      for (const held of device.held()) {
        if (held.local.includes(marker)) where.push(`${device.id}:held:${held.id}`)
      }
    }
    const now = where.join(' ')
    if (now !== this.followed) {
      this.trace.push(`   ${String(this.clock.now)} ${marker} at ${now || 'nowhere'}`)
      this.followed = now
    }
  }
  private async quiet(): Promise<boolean> {
    this.network.faults = CALM
    for (const [index, device] of this.devices.entries()) {
      this.connect(device, true)
      if (!device.running) await this.step({ t: 'launch', device: index })
    }
    return this.still(async () => {
      for (const [index, device] of this.devices.entries()) {
        for (let left = device.held().length; left > 0; left--) {
          const choice = this.random.pick(['mine', 'theirs', 'both'] as const) ?? 'mine'
          await this.step({ t: 'answer', device: index, choice })
        }
      }
    })
  }
  private async still(before = () => Promise.resolve()): Promise<boolean> {
    let still = 0
    let last = ''
    for (let round = 0; round < 60; round++) {
      await before()
      const sent = this.sent
      for (const device of this.devices) if (device.running) this.startPass(device)
      for (let guard = 0; guard < 10_000 && (this.passes.size || !this.network.quiet()); guard++) {
        await this.tick()
      }
      for (const one of this.devices) this.classifications.push(...one.classified())
      const views = await Promise.all(this.devices.map((device) => device.view()))
      const now = JSON.stringify([await this.account.view(), views, this.devices.map((device) => device.held().length)])
      still = now === last && this.sent === sent ? still + 1 : 0
      last = now
      if (still >= 2) return true
    }
    return false
  }
  async run(): Promise<Report> {
    const { script, steps = script ? 0 : 60 } = this.options
    for (const step of script ?? []) await this.step(step)
    for (let at = 0; at < steps; at++) await this.step(this.drawn())
    const failures: string[] = []
    if (!(await this.quiet())) failures.push('never went quiet')
    const account = await this.account.view()
    const devices: (View & { id: string })[] = []
    for (const device of this.devices) {
      devices.push({ ...(await device.view()), id: device.id })
      const disk = await device.filed?.()
      for (const one of disk?.missing ?? []) failures.push(`${device.id} has ${one} without its file`)
      for (const one of disk?.stray ?? []) failures.push(`${device.id} has a file nobody knows at ${one}`)
    }
    failures.push(
      ...judge(this.book, account, devices, this.classifications, this.account.hiddenFrom?.bind(this.account)),
    )
    return {
      seed: this.options.seed,
      failures,
      trace: this.trace,
      account,
      classified: this.classifications.length,
      held: this.classifications.filter((one) => one.held).length,
      twins: this.book.joined.size,
    }
  }
}
function joiningCreates(body: Uint8Array): Map<string, string> | null {
  const ops = opsRequestOf(unframe(body))?.ops ?? []
  const joining = ops.flatMap((op) => (op.t === 'create' && (op.hash || op.mergeable) ? [[op.op, op.id] as const] : []))
  return joining.length ? new Map(joining) : null
}
function carries(route: Route, body: Uint8Array): boolean {
  if (route === 'keep') return true
  if (route === 'ops') return (opsRequestOf(unframe(body))?.ops.length ?? 0) > 0
  if (route === 'push') return (pushRequestOf(unframe(body))?.docs.length ?? 0) > 0
  return false
}
export function simulate(options: Options): Promise<Report> {
  return new Run(options).run()
}
