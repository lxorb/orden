import { type Action, type EntryView, pathsIn, type Pick } from './adapters'
import { markersIn } from './checks'
import { type Options, Run, type Step } from './run'
import { byPosition } from '../../src/order'

type Said = Record<string, string | null>
type Standing = Map<string, Said>
type Kind = 'lost' | 'aside' | 'stale' | 'revived' | 'found' | 'kept' | 'twice' | 'once' | 'placed' | 'ordered' | 'owed'
interface Difference {
  turn: number
  where: string
  kind: Kind
  words: string[]
  since: readonly Step[]
  old: Said
  now: Said
}
export interface Known {
  name: string
  holds: (difference: Difference) => boolean
}
export interface Pair {
  old: Omit<Options, 'seed'>
  now: Omit<Options, 'seed'>
  known?: readonly Known[]
  onlyWhole?: boolean
}
interface Turn {
  turn: number
  step: Step
}
interface Verdict {
  seed: number
  turns: number
  known?: string
  found?: Difference
  script: Turn[]
}
const TYPES = ['type', 'cut', 'drop-paragraph', 'append-day']
export function cutWhileTyping({ since, kind, words }: Difference): boolean {
  const typed = new Set(
    since.flatMap((one) => (one.t === 'act' && 'words' in one.action ? wordsOf(one.action.words) : [])),
  )
  if (kind === 'lost' && words.some((word) => typed.has(word))) return false
  const unsaved = new Set<number>()
  for (const step of since) {
    if (step.t === 'crash' && unsaved.has(step.device)) return true
    if (step.t !== 'act') continue
    if (TYPES.includes(step.action.t)) unsaved.add(step.device)
    else if (step.action.t === 'save') unsaved.delete(step.device)
  }
  return false
}
export function deletedWhileArranged({ since, kind, old, now }: Difference): boolean {
  const acts = since.flatMap((one) => (one.t === 'act' ? [one.action] : []))
  const gone = acts.flatMap((one) => (one.t === 'delete' ? [String(one.target)] : []))
  const without = (said: Said) =>
    Object.fromEntries(
      Object.entries(said).filter(([path]) => !gone.some((at) => path === at || path.startsWith(`${at}/`))),
    )
  if (!gone.length || !acts.some((one) => one.t === 'place')) return false
  return kind === 'stale' || kind === 'revived' || same(without(old), without(now))
}
const wordsOf = (text: string) => text.match(/\S+/g) ?? []
function counted(words: readonly string[]): Map<string, number> {
  const out = new Map<string, number>()
  for (const word of words) out.set(word, (out.get(word) ?? 0) + 1)
  return out
}
function laid(entries: readonly EntryView[], textOf: (id: string) => string): Said {
  const pathOf = pathsIn(entries)
  const out: Said = {}
  for (const { id, kind } of entries) {
    let at = pathOf(id)
    while (at in out) at += ' (again)'
    out[at] = kind === 'folder' ? null : textOf(id)
  }
  return out
}
function ordered(entries: readonly EntryView[]): Said {
  const pathOf = pathsIn(entries)
  const out: Said = {}
  for (const { id, parent } of entries.filter((one) => one.pos !== undefined).sort(byPosition)) {
    const at = parent === null ? '' : pathOf(parent)
    out[at] = `${out[at] ?? ''}${pathOf(id)}\n`
  }
  return out
}
async function standing(run: Run, retired: ReadonlySet<string>) {
  const account = await run.account.view()
  const versions = new Set(account.versions.flatMap(wordsOf))
  const anywhere = [...Object.values(account.texts), ...account.versions].flatMap(markersIn)
  const alive = [...new Set(anywhere)].filter((marker) => !retired.has(marker)).sort()
  const out: Standing = new Map([
    ['account', laid(account.entries, (id) => account.texts[id] ?? '')],
    ['anywhere', { '': alive.join(' ') }],
    ['order', ordered(account.entries)],
  ])
  for (const device of run.devices) {
    if (!device.running) continue
    const view = await device.view()
    const text = (id: string) => (view.away?.includes(id) ? '(away)' : (view.texts[id] ?? ''))
    const pathOf = pathsIn(view.entries)
    out.set(`${device.id} files`, device.files?.() ?? {})
    out.set(`${device.id} shows`, laid(view.entries, text))
    out.set(`${device.id} asks`, Object.fromEntries(device.held().map(({ id, local }) => [pathOf(id), local])))
    out.set(`${device.id} owes`, { '': [...((await device.owes?.()) ?? [])].sort().join('\n') })
  }
  return { registers: out, versions }
}
const texts = (said: Said) => Object.values(said).filter((text) => text !== null)
const same = (one: Said, other: Said) =>
  Object.keys(one).length === Object.keys(other).length && Object.entries(one).every(([at, text]) => other[at] === text)
interface Beside {
  retired: ReadonlySet<string>
  versions: { old: ReadonlySet<string>; now: ReadonlySet<string> }
}
function told(where: string, old: Said, now: Said, { retired, versions }: Beside): [Kind, string[]] {
  if (where.endsWith('owes')) return ['owed', []]
  if (where === 'order') return ['ordered', []]
  const [had, has] = [counted(texts(old).flatMap(wordsOf)), counted(texts(now).flatMap(wordsOf))]
  const lost = [...had.keys()].filter((word) => !has.has(word))
  const markers = lost.flatMap(markersIn)
  if (markers.length && markers.every((marker) => retired.has(marker))) return ['stale', lost]
  if (lost.length) return [lost.every((word) => versions.now.has(word)) ? 'aside' : 'lost', lost]
  const found = [...has.keys()].filter((word) => !had.has(word))
  const revived = found.filter((word) => markersIn(word).some((marker) => retired.has(marker)))
  if (revived.length) return ['revived', revived]
  if (found.length) return [found.every((word) => versions.old.has(word)) ? 'kept' : 'found', found]
  const twice = [...has].filter(([word, count]) => count > (had.get(word) ?? 0)).map(([word]) => word)
  if (twice.length) return ['twice', twice]
  const once = [...had].filter(([word, count]) => count > (has.get(word) ?? 0)).map(([word]) => word)
  if (once.length) return ['once', once]
  const bags = (said: Said) =>
    Object.fromEntries(Object.entries(said).map(([at, text]) => [at, text && wordsOf(text).sort().join(' ')]))
  return [same(bags(old), bags(now)) ? 'ordered' : 'placed', []]
}
async function apart(old: Run, now: Run, turn: number, since: readonly Step[]): Promise<Difference[]> {
  const { retired } = old.book
  const [before, after] = [await standing(old, retired), await standing(now, retired)]
  const beside = { retired, versions: { old: before.versions, now: after.versions } }
  const out: Difference[] = []
  for (const where of new Set([...before.registers.keys(), ...after.registers.keys()])) {
    const [one, other] = [before.registers.get(where) ?? {}, after.registers.get(where) ?? {}]
    if (same(one, other)) continue
    const [kind, words] = told(where, one, other, beside)
    out.push({ turn, where, kind, words, since, old: one, now: other })
  }
  return out
}
class Twins {
  readonly old: Run
  readonly now: Run
  private since: Step[] = []
  private readonly binned = new Map<number, string[]>()
  constructor(
    private readonly pair: Pair,
    seed: number,
  ) {
    const { old, now } = pair
    this.old = new Run({ ...old, seed, keyed: true })
    this.now = new Run({ ...now, seed, keyed: true })
  }
  async play({ turn, step }: Turn): Promise<Difference[]> {
    await this.old.step(step, turn)
    await this.now.step(step, turn)
    this.since.push(step)
    const whole = this.old.devices.every(({ id, running }) => running && !this.old.network.isOffline(id))
    if (step.t !== 'rest' || (this.pair.onlyWhole && !whole)) return []
    const { since } = this
    this.since = []
    return apart(this.old, this.now, turn, since)
  }
  async drawn(): Promise<Step> {
    const step = this.old.drawn()
    if (step.t !== 'act') return step
    const action = await this.aimed(step.device, step.action)
    return action ? { ...step, action } : { t: 'wait', ticks: 1 }
  }
  private async aimed(device: number, action: Action): Promise<Action | null> {
    const sides = await Promise.all([this.old, this.now].map((run) => this.reached(run, device)))
    const both = (of: 'all' | 'folders' | 'notes') =>
      (sides[0]?.[of] ?? []).filter((path) => sides[1]?.[of].includes(path)).sort()
    const at = (pick: Pick, of: 'all' | 'folders' | 'notes') => {
      const paths = both(of)
      return typeof pick === 'string' ? pick : paths[Math.floor(pick * paths.length)]
    }
    if (action.t === 'restore') {
      const thrown = this.binned.get(device) ?? []
      const id = this.old.random.pick(thrown)
      return id === undefined ? null : { t: 'restore', id }
    }
    if ('note' in action) {
      const note = at(action.note, 'notes')
      return note === undefined ? null : { ...action, note }
    }
    const folder = 'folder' in action && action.folder !== null ? (at(action.folder, 'folders') ?? null) : null
    if (action.t === 'create' || action.t === 'mkdir') return { ...action, folder }
    if (!('target' in action)) return action
    const target = at(action.target, 'all')
    if (target === undefined) return null
    if (action.t === 'delete') this.binned.set(device, [...(this.binned.get(device) ?? []), target])
    return action.t === 'move' ? { ...action, target, folder } : { ...action, target }
  }
  private async reached(run: Run, device: number) {
    const one = run.devices[device]
    const { entries, texts: held } = (await one?.view()) ?? { entries: [], texts: {} }
    const pathOf = pathsIn(entries)
    const asking = new Set(one?.held().map(({ id }) => id))
    const all = entries.map(({ id }) => pathOf(id)).filter((path, at, paths) => paths.indexOf(path) === at)
    const of = (chosen: readonly EntryView[]) => chosen.map(({ id }) => pathOf(id)).filter((path) => all.includes(path))
    return {
      all,
      folders: of(entries.filter(({ kind }) => kind === 'folder')),
      notes: of(entries.filter(({ id, kind }) => kind !== 'folder' && id in held && !asking.has(id))),
    }
  }
}
async function replayed(pair: Pair, seed: number, script: readonly Turn[]): Promise<Difference[]> {
  const twins = new Twins(pair, seed)
  for (const one of script) {
    const found = await twins.play(one)
    if (found.length) return found
  }
  return []
}
const unknown = ({ known = [] }: Pair, found: readonly Difference[]) =>
  found.find((one) => !known.some(({ holds }) => holds(one)))
async function shortest(pair: Pair, seed: number, script: Turn[], first: Difference) {
  const fails = async (tried: Turn[]) => {
    const one = unknown(pair, await replayed(pair, seed, tried))
    return one?.kind === first.kind ? one : undefined
  }
  let [short, found] = [script, first]
  for (let size = Math.ceil(short.length / 2); size >= 1; size = size === 1 ? 0 : Math.ceil(size / 2)) {
    for (let at = short.length - size; at > -size; at -= size) {
      const tried = [...short.slice(0, Math.max(0, at)), ...short.slice(at + size)]
      const still = await fails(tried)
      if (still) [short, found] = [tried, still]
    }
  }
  return { script: short, found }
}
const LEAVES = 0.02
const RESTS = 0.3
export async function lockstep(pair: Pair, seed: number, steps = 60): Promise<Verdict> {
  const twins = new Twins(pair, seed)
  const { random, devices } = twins.old
  const script: Turn[] = []
  const play = async (step: Step): Promise<Verdict | null> => {
    const one = { turn: script.length + 1, step }
    script.push(one)
    const differences = await twins.play(one)
    if (!differences.length) return null
    const first = unknown(pair, differences)
    const name = pair.known?.find(({ holds }) => differences.some(holds))?.name
    if (!first) return { seed, turns: script.length, script, ...(name === undefined ? {} : { known: name }) }
    return { seed, turns: script.length, ...(await shortest(pair, seed, script, first)) }
  }
  const leaves = (device: number): Step[] => [
    { t: 'sign-out', device },
    { t: 'online', device },
    { t: 'launch', device },
    { t: 'pass', device },
    { t: 'wait', ticks: random.between(1, 30) },
    ...(random.chance(0.5) ? [{ t: 'crash' as const, device }] : []),
    { t: 'launch', device },
    { t: 'rest' },
  ]
  const rest: Step = { t: 'rest' }
  const back = devices.flatMap((_, device): Step[] => [
    { t: 'online', device },
    { t: 'launch', device },
  ])
  for (let at = 0; at < steps; at++) {
    const next =
      random.chance(LEAVES) && [...devices, ...twins.now.devices].every((device) => 'signOut' in device)
        ? leaves(random.int(devices.length))
        : [await twins.drawn(), ...(random.chance(RESTS) ? [...(random.chance(0.5) ? back : []), rest] : [])]
    for (const step of next) {
      const over = await play(step)
      if (over) return over
    }
  }
  const answers = devices.map((_, device): Step => ({ t: 'answer', device, choice: 'both' }))
  for (const step of [...back, rest, ...answers, rest, ...answers, rest]) {
    const over = await play(step)
    if (over) return over
  }
  return { seed, turns: script.length, script }
}
export function saidOf({ seed, found, script }: Verdict): string {
  if (!found) return ''
  const { turn, where, kind, words, old, now } = found
  return [
    `seed ${String(seed)}: ${where} ${kind} ${words.join(' ')} at ${String(turn)}`,
    ...script.map((one) => `  ${String(one.turn)} ${JSON.stringify(one.step)}`),
    `  old ${JSON.stringify(old)}`,
    `  now ${JSON.stringify(now)}`,
  ].join('\n')
}
