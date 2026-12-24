import { blank } from '@orden/pass/envelope'
import type { Envelope, Item, Login } from '@orden/pass/types'
import { Dead, type Chance, Device, type Person, type Window, type World, worldOf } from './world'

type Env = ConstructorParameters<typeof World>[0]
export interface Step {
  kind: Kind
  device: number
  window: number
  seed: number
  wait: boolean
}
export interface Written {
  token: string
  device: Device
  n: number
  knew: number
  kept: boolean
  over: string | null
  vault: string | null
  item: string | null
}
interface Ended {
  n: number
  device: Device
  knew: number
  tokens: Set<string>
  items: Set<string>
  why: string
  sure: boolean
}
type Work = (at: Window, chance: Chance, run: Run) => Promise<unknown>
const FIELDS = ['username', 'password', 'note'] as const
const ROLES = ['viewer', 'editor', 'manager'] as const
class Dice implements Chance {
  constructor(private state: number) {}
  next(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0
    let t = Math.imul(this.state ^ (this.state >>> 15), this.state | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  int(below: number): number {
    return Math.floor(this.next() * below)
  }
  chance(probability: number): boolean {
    return this.next() < probability
  }
  pick<T>(list: readonly T[]): T | undefined {
    return list[this.int(list.length)]
  }
}
export function tokensOf({ content, attachments }: Pick<Envelope, 'content' | 'attachments'>): string[] {
  const { username, password, note, title } = content as Login
  return [title, username, password, note, ...attachments.map((one) => one.name)].filter((one) => /^[tf]\d+$/.test(one))
}
function itemOf(at: Window, chance: Chance): Item {
  const newest = [...at.pass.items].sort((a, b) => b.modified - a.modified).slice(0, 1)
  const item = chance.pick(chance.chance(0.4) ? newest : at.pass.items)
  if (!item) throw new Error('nothing there')
  at.touched.push(`item ${item.id.slice(0, 4)}`)
  return item
}
const vaultOf = (at: Window, chance: Chance, may: readonly string[] = ['owner', 'manager', 'editor', 'viewer']) => {
  const vault = chance.pick(at.pass.vaults.filter((one) => may.includes(one.role)))
  if (!vault) throw new Error('no such vault')
  at.touched.push(`vault ${vault.id.slice(0, 4)}`)
  return vault
}
const other = (run: Run, at: Window, chance: Chance) => {
  const who = chance.pick(run.people.filter((one) => one !== at.device.person))
  if (!who) throw new Error('nobody else')
  return who.email
}
const WORK = {
  create: async (at, chance, run) => {
    const vault = vaultOf(at, chance)
    const title = run.token(at.device)
    const password = run.token(at.device)
    const { id } = await at.pass.create(vault.id, { ...blank('login'), title: title.token, password: password.token })
    for (const one of [title, password]) Object.assign(one, { kept: true, vault: vault.id, item: id })
  },
  edit: async (at, chance, run) => {
    const item = itemOf(at, chance)
    const field = item.content.kind === 'login' ? (chance.pick(FIELDS) ?? 'note') : 'note'
    const next = run.token(at.device)
    await at.pass.update(item.id, (now) => {
      next.over = (now as Login)[field]
      next.vault = item.vault
      next.item = item.id
      return { ...now, [field]: next.token }
    })
    next.kept = true
  },
  trash: (at, chance) => at.pass.trash([itemOf(at, chance).id]),
  restore: (at, chance) => at.pass.restore([itemOf(at, chance).id]),
  remove: (at, chance, run) => {
    const item = itemOf(at, chance)
    return run.ending(at, [item], 'remove', () => at.pass.remove([item.id]))
  },
  emptyTrash: (at, _chance, run) =>
    run.ending(
      at,
      at.pass.items.filter((one) => one.trashed !== null),
      'emptyTrash',
      () => at.pass.emptyTrash(),
    ),
  move: (at, chance) => at.pass.move([itemOf(at, chance).id], vaultOf(at, chance).id),
  moveAll: (at, chance) => at.pass.moveAll(vaultOf(at, chance).id, vaultOf(at, chance).id),
  makeVault: (at, chance) => at.pass.createVault({ name: `v${String(chance.int(100))}` }),
  renameVault: (at, chance) => at.pass.updateVault(vaultOf(at, chance).id, { name: `v${String(chance.int(100))}` }),
  removeVault: async (at, chance, run) => {
    const vault = vaultOf(at, chance)
    const inside = at.pass.items.filter((one) => one.vault === vault.id)
    await run.ending(at, inside, 'removeVault', () => at.pass.deleteVault(vault.id))
  },
  versionBack: async (at, chance, run) => {
    const item = itemOf(at, chance)
    const version = chance.pick(await at.pass.history(item.id))
    if (version) await run.ending(at, [item], 'versionBack', () => at.pass.restoreVersion(item.id, version.rev))
  },
  clearHistory: async (at, chance, run) => {
    const item = itemOf(at, chance)
    const all = [item, ...(await at.pass.history(item.id))]
    await run.ending(at, all, 'clearHistory', () => at.pass.clearHistory(item.id))
  },
  deletedBack: async (at, chance, run) => {
    const item = chance.pick(await at.pass.deletedElsewhere())
    if (item) await run.ending(at, [item], 'deletedBack', () => at.pass.restoreDeleted(item))
  },
  attach: async (at, chance, run) => {
    const item = itemOf(at, chance)
    const file = run.token(at.device, 'f')
    const bytes = new TextEncoder().encode(`bytes of ${file.token}`)
    await at.pass.attach(item.id, { id: crypto.randomUUID(), name: file.token, type: 'text/plain', bytes })
    file.kept = true
  },
  detach: async (at, chance, run) => {
    const item = itemOf(at, chance)
    const file = chance.pick(item.attachments)
    if (file) {
      const only = { ...item, content: blank('note'), attachments: [file] }
      await run.ending(at, [only], 'detach', () => at.pass.detach(item.id, file.id))
    }
  },
  invite: async (at, chance, run) => {
    const vault = vaultOf(at, chance, ['owner', 'manager'])
    const person = await at.pass.person(other(run, at, chance))
    const sure = person.key && !chance.chance(0.2) ? await at.pass.codesMatch(person) : person
    await at.pass.invite(vault.id, sure, chance.pick(ROLES) ?? 'editor')
  },
  confirm: async (at, chance) => {
    const vault = vaultOf(at, chance, ['owner', 'manager'])
    const member = chance.pick((await at.pass.members(vault.id)).filter((one) => one.state === 'confirm'))
    if (member)
      await at.pass.confirmMember(vault.id, await at.pass.codesMatch(await at.pass.memberPerson(member)), member.role)
  },
  accept: async (at, chance) => {
    await at.synced()
    const invite = chance.pick(at.graph.sync.invites)
    if (invite) await at.pass.acceptInvite(invite as never)
  },
  decline: async (at, chance) => {
    const invite = chance.pick(at.graph.sync.invites)
    if (invite) await at.pass.declineInvite(invite.vault)
  },
  role: (at, chance, run) =>
    at.pass.setRole(
      vaultOf(at, chance, ['owner', 'manager']).id,
      other(run, at, chance),
      chance.pick(ROLES) ?? 'editor',
    ),
  evict: (at, chance, run) =>
    at.pass.removeMember(vaultOf(at, chance, ['owner', 'manager']).id, other(run, at, chance)),
  leave: (at, chance) => at.pass.leave(vaultOf(at, chance, ['manager', 'editor', 'viewer']).id),
  handOn: (at, chance, run) => at.pass.transfer(vaultOf(at, chance, ['owner']).id, other(run, at, chance)),
  password: async (at, chance, run) => {
    const { passwords } = at.device.person
    const next = `password ${String(run.world.n)}.${String(chance.int(1000))}`
    passwords.unshift(next)
    for (const old of passwords.slice(1)) {
      if (!(await at.pass.changePassword(old, next))) continue
      run.world.heard.push(`${at.device.name} has the password ${next}`)
      return
    }
  },
  lock: (at) => {
    at.pass.lock()
    return Promise.resolve()
  },
  newRecovery: async (at) => {
    const { passwords, recoveries } = at.device.person
    for (const one of passwords) {
      const code = await at.pass.newRecovery(one)
      if (code !== null) return recoveries.unshift(code)
    }
    return null
  },
  recover: async (at, chance, run) => {
    const { passwords, recoveries } = at.device.person
    at.pass.lock()
    for (const recovery of recoveries) {
      if (!(await at.pass.unlock({ recovery }))) continue
      const next = `recovered ${String(run.world.n)}.${String(chance.int(1000))}`
      passwords.unshift(next)
      await at.pass.changePassword('', next)
      return
    }
  },
  importItems: async (at, chance, run) => {
    const into = chance.chance(0.5) ? 'new' : vaultOf(at, chance, ['owner', 'manager']).id
    const tokens = [run.token(at.device), run.token(at.device)]
    const items = tokens.map((one) => ({
      content: { ...blank('login'), title: one.token },
      created: null,
      modified: null,
      pinned: false,
      trashed: false,
      folder: chance.chance(0.5) ? 'Brought/Here' : null,
    }))
    await at.pass.importItems({ vaults: [{ name: 'Brought', items }], skipped: [] }, into)
    for (const one of tokens) {
      const item = at.pass.items.find((it) => it.content.title === one.token)
      Object.assign(one, { kept: true, vault: item?.vault ?? null, item: item?.id ?? null })
    }
  },
  ownPass: async (at, _chance, run) => {
    if (run.world.devices.length > 5) return
    await run.withOwnPass(at)
  },
  adopt: (at) => at.adopted(),
  sync: (at) => at.synced(),
  offline: (at) => Promise.resolve((at.device.online = !at.device.online)),
  losing: (at, chance) => Promise.resolve((at.device.losing = at.device.losing ? 0 : chance.next() / 3)),
  full: (at) => Promise.resolve((at.device.full = !at.device.full)),
  cut: (at, chance) => Promise.resolve((at.device.cutIn = chance.int(40))),
  window: (at) => (at.device.windows.length < 2 ? at.device.open() : Promise.resolve(at.device.windows.pop())),
} satisfies Record<string, Work>
type Kind = keyof typeof WORK
const ODDS: Partial<Record<Kind, number>> = {
  edit: 14,
  create: 5,
  sync: 18,
  move: 3,
  attach: 2,
  accept: 4,
  invite: 3,
  cut: 2,
}
const KINDS = (Object.keys(WORK) as Kind[]).flatMap((kind) => Array<Kind>(ODDS[kind] ?? 1).fill(kind))
export function planOf(seed: number, steps: number): Step[] {
  const dice = new Dice(seed)
  return Array.from({ length: steps }, () => ({
    kind: dice.pick(KINDS) ?? 'sync',
    device: dice.int(1000),
    window: dice.int(1000),
    seed: dice.int(2 ** 31),
    wait: dice.chance(0.7),
  }))
}
const LIMIT = 30_000
const ENDING = new Set<Kind>([
  'remove',
  'emptyTrash',
  'removeVault',
  'versionBack',
  'clearHistory',
  'deletedBack',
  'detach',
])
const EXPECTED =
  /power is gone|nothing there|no such|nobody else|offline|answer was lost|disk is full|your role|Pass is locked|Pass was locked|owner|last vault|safety code|invit|already|Lock and unlock|open Pass once more|new key covers|vault has a newer key|not ready|No such|stale|was not set up|request failed|not set up|must keep/i
export class Run {
  readonly world: World
  readonly log: string[] = []
  readonly faults: string[] = []
  readonly written = new Map<string, Written>()
  readonly ended: Ended[] = []
  private readonly pending = new Map<Promise<unknown>, Device>()
  private made = 0
  constructor(
    env: Env,
    readonly people: Person[],
    readonly seed: number,
  ) {
    this.world = worldOf(env, new Dice(seed ^ 0x5eed))
  }
  token(device: Device, kind = 't'): Written {
    const token = `${kind}${String(++this.made)}`
    const { n } = this.world
    const one = { token, device, n, knew: device.knows, kept: false, over: null, vault: null, item: null }
    device.windows[0]?.touched.push(token)
    this.written.set(token, one)
    return one
  }
  async ending(at: Window, items: readonly Item[], why: string, run: () => Promise<unknown>): Promise<void> {
    const { n } = this.world
    const { device } = at
    const isWhole = ['remove', 'emptyTrash', 'removeVault'].includes(why)
    const past = isWhole ? await Promise.all(items.map((item) => at.pass.history(item.id))) : []
    const one: Ended = {
      n,
      device,
      knew: device.knows,
      why,
      sure: false,
      tokens: new Set([...items, ...past.flat()].flatMap(tokensOf)),
      items: new Set(items.map((item) => item.id)),
    }
    this.ended.push(one)
    try {
      await run()
      one.sure = true
    } catch (error) {
      if (!(error instanceof Dead)) this.ended.splice(this.ended.indexOf(one), 1)
      throw error
    }
  }
  async withOwnPass(at: Window): Promise<void> {
    const { devices } = this.world
    const { person } = at.device
    const count = devices.filter((one) => one.person === person).length
    const device = new Device(`${person.email.split('@')[0] ?? ''}${String(count + 1)}`, person)
    device.online = false
    const window = await device.open()
    const token = this.token(device)
    await window.run(async () => {
      await window.pass.setup(person.passwords[0] ?? '')
      const { id, vault } = await window.pass.create(window.pass.vaultForNew(), {
        ...blank('login'),
        title: token.token,
      })
      Object.assign(token, { vault, item: id })
    })
    if (!at.alive) return
    token.kept = true
    devices.push(device)
  }
  async start(devices: readonly number[]): Promise<void> {
    for (const [index, count] of devices.entries()) {
      const person = this.people[index]
      if (!person) continue
      for (let at = 0; at < count; at++) {
        const device = new Device(`${person.email.split('@')[0] ?? ''}${String(at + 1)}`, person)
        device.skew = [0, 40_000, -3_600_000, 700][this.world.devices.length % 4] ?? 0
        this.world.devices.push(device)
        const window = await device.open()
        await window.run(() => window.synced())
        if (at === 0) person.recoveries.push(await window.run(() => window.pass.setup(person.passwords[0] ?? '')))
        else if ((await window.run(() => window.unlock())) === null) throw new Error('the second device did not open')
        await window.run(() => window.synced())
      }
    }
  }
  async share(roles: readonly (typeof ROLES)[number][]): Promise<void> {
    const at = (name: string) => this.world.devices.find((one) => one.name === `${name}1`)?.windows[0]
    const ada = at('ada')
    if (!ada) return
    const make = async (vault: string) => {
      const [title, password] = [this.token(ada.device), this.token(ada.device)]
      const { id } = await ada.pass.create(vault, { ...blank('login'), title: title.token, password: password.token })
      for (const one of [title, password]) Object.assign(one, { kept: true, vault, item: id })
    }
    const vault = await ada.run(async () => {
      const { id } = await ada.pass.createVault({ name: 'Family' })
      for (const one of [id, id, ada.pass.vaults[0]?.id ?? id]) await make(one)
      await ada.synced()
      return id
    })
    for (const [index, role] of roles.entries()) {
      const person = this.people[index + 1]
      const guest = person && at(person.email.split('@')[0] ?? '')
      if (!guest) continue
      await ada.run(async () => {
        await ada.pass.invite(vault, await ada.pass.codesMatch(await ada.pass.person(person.email)), role)
      })
      await guest.run(async () => {
        await guest.synced()
        for (const invite of guest.graph.sync.invites) await guest.pass.acceptInvite(invite as never)
      })
    }
  }
  async step(step: Step): Promise<void> {
    const device = this.world.devices[step.device % this.world.devices.length]
    if (!device) return
    const chance = new Dice(step.seed)
    if (!device.windows.length) {
      try {
        await device.open()
      } catch (error) {
        this.log.push(`${device.name} did not start: ${String(error)}`)
        return
      }
    }
    const at = device.windows[step.window % device.windows.length]
    if (!at) return
    const isEnding = ENDING.has(step.kind)
    if (isEnding) {
      await this.idle(device)
      await at.run(() => at.pass.catchUp()).catch(() => undefined)
    }
    const work = this.worked(step, at, chance)
    this.pending.set(work, device)
    void work.finally(() => this.pending.delete(work))
    if (step.wait || isEnding) await work
  }
  async idle(device: Device): Promise<void> {
    await Promise.all([...this.pending].filter(([, on]) => on === device).map(([work]) => work))
  }
  private async worked({ kind }: Step, at: Window, chance: Chance): Promise<void> {
    const name = `${at.device.name}${at.device.windows.indexOf(at) ? "'" : ''} ${kind}`
    let clock: ReturnType<typeof setTimeout> | undefined
    const late = new Promise<never>((_, reject) => {
      clock = setTimeout(() => reject(new Error('never answered')), LIMIT)
    })
    try {
      await Promise.race([
        late,
        at.run(async () => {
          if (at.pass.state === 'loading') await at.synced()
          if (at.pass.state === 'locked' && kind !== 'sync' && kind !== 'lock') await at.unlock()
          if (!at.alive) throw new Dead()
          await (WORK[kind] as Work)(at, chance, this)
        }),
      ])
      this.log.push(`${name} ${at.touched.splice(0).join(' ')} at ${String(this.world.n)}`)
    } catch (error) {
      const said = error instanceof Error ? error.message || String(error.cause) : String(error)
      this.log.push(`${name} ${at.touched.splice(0).join(' ')} refused: ${said}`)
      if (!EXPECTED.test(said)) this.faults.push(`${name} refused: ${said}`)
    } finally {
      clearTimeout(clock)
    }
  }
  async quiet(): Promise<void> {
    await Promise.all(this.pending.keys())
    const { world } = this
    for (const device of world.devices) {
      Object.assign(device, { online: true, full: false, losing: 0, cutIn: null })
      if (!device.windows.length) await device.open()
    }
    const all = world.devices.flatMap((one) => one.windows)
    let still = ''
    for (let round = 0; round < 14; round++) {
      const unsettled: Window[] = []
      for (const at of all) {
        await at.run(async () => {
          await at.synced()
          await at.adopted()
          if ((await at.unlock()) === null) throw new Error(`${at.device.name}: no password opens it`)
          await at.synced()
          await at.pass.catchUp()
          const files = (await at.graph.waiting()) as { refused?: string }[]
          if (at.graph.sync.state !== 'synced' && !files.some((one) => one.refused)) unsettled.push(at)
        })
      }
      const next = JSON.stringify([
        world.env.db.prepare('select vault_id, id, rev from pass_items order by 1, 2').all(),
        world.env.db.prepare('select id, rev, key_version from pass_vaults order by 1').all(),
      ])
      if (!unsettled.length && next === still) return
      still = next
    }
    for (const at of all) {
      const files = await at.run(() => at.graph.waiting())
      const rows = await at.run(() => at.graph.local.readItems())
      const vaults = await at.run(() => at.graph.local.readVaults())
      const waiting = [...rows, ...vaults]
        .filter((one) => one.pending)
        .map((one) => ({ ...one, body: '', key: '', meta: '' }))
      if (files.length || waiting.length) this.log.push(`${at.device.name} waits: ${JSON.stringify([files, waiting])}`)
    }
    this.faults.push(`never settles: ${all.map((at) => `${at.device.name} ${at.graph.sync.state}`).join(', ')}`)
  }
}
