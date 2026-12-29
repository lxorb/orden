const NODE_FIELDS = new Set(
  'id type x y width height color text file subpath url label background backgroundStyle'.split(' '),
)
const EDGE_FIELDS = new Set('id fromNode fromSide fromEnd toNode toSide toEnd color label'.split(' '))
const TOP_FIELDS = new Set(['nodes', 'edges', 'orden', 'nib'])
export function ownOf(file: Record<string, unknown>): Fields | undefined {
  if (isRecord(file.orden)) return file.orden
  return isRecord(file.nib) ? file.nib : undefined
}
export function keptOwn(file: Record<string, unknown>, own: Fields | null): void {
  delete file.nib
  if (own) file.orden = own
  else delete file.orden
}
const ORDEN_FIELDS = new Set(
  'version icon iconColor pages ink shapes order words sizes align fit hug locked at gone moved outside'.split(' '),
)
const RECORD = 'outside'
type Fields = Record<string, unknown>
export interface Extras {
  top: Fields
  orden: Fields
  nodes: Map<string, Fields>
  edges: Map<string, Fields>
  ink: Map<string, Fields>
  shapes: Map<string, Fields>
  fields: Map<string, Fields>
  generations: Map<string, number>
  buried: Map<string, number>
}
const LISTS = [
  ['node', 'nodes'],
  ['edge', 'edges'],
  ['ink', 'ink'],
  ['shape', 'shapes'],
  ['field', 'fields'],
] as const
type Kind = (typeof LISTS)[number][0] | 'top' | 'orden'
const named = (kind: Kind, id: string): string => `${kind}:${id}`
const FORMER_OWN = 'nib:'
function carriedNames<T>(entries: readonly (readonly [string, T])[]): [string, T][] {
  const now = new Set(entries.map(([name]) => name))
  const out: [string, T][] = []
  for (const [name, held] of entries) {
    if (!name.startsWith(FORMER_OWN)) out.push([name, held])
    else if (!now.has(named('orden', name.slice(FORMER_OWN.length)))) {
      out.push([named('orden', name.slice(FORMER_OWN.length)), held])
    }
  }
  return out
}
const isRecord = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const idOf = (value: Fields): string | null => (typeof value.id === 'string' && value.id ? value.id : null)
function beyond(value: Fields, known: ReadonlySet<string>): Fields | null {
  let out: Fields | null = null
  for (const [key, held] of Object.entries(value)) {
    if (known.has(key)) continue
    out ??= {}
    out[key] = held
  }
  return out
}
const none = (): Extras => ({
  top: {},
  orden: {},
  nodes: new Map(),
  edges: new Map(),
  ink: new Map(),
  shapes: new Map(),
  fields: new Map(),
  generations: new Map(),
  buried: new Map(),
})
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`
  if (isRecord(value)) {
    const keys = Object.keys(value)
      .filter((key) => value[key] !== undefined)
      .sort()
    return `{${keys.map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`
  }
  return JSON.stringify(value ?? null)
}
function fingerprint(value: unknown): string {
  let hash = 0x811c9dc5
  const text = canonical(value)
  for (let at = 0; at < text.length; at++) {
    hash ^= text.charCodeAt(at)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash.toString(36)
}
function everyOf(extras: Extras): Map<string, unknown> {
  const out = new Map<string, unknown>()
  for (const [key, held] of Object.entries(extras.top)) out.set(named('top', key), held)
  for (const [key, held] of Object.entries(extras.orden)) out.set(named('orden', key), held)
  for (const [kind, list] of LISTS) for (const [id, held] of extras[list]) out.set(named(kind, id), held)
  return out
}
function entryOf(entry: unknown): { print: string | null; generation: number } | null {
  if (typeof entry !== 'string') return null
  const buried = entry.startsWith('~')
  const at = entry.lastIndexOf('.')
  const generation = Number(buried ? entry.slice(1) : entry.slice(at + 1))
  if (!Number.isInteger(generation) || generation < 0) return null
  if (buried) return { print: null, generation }
  return at > 0 ? { print: entry.slice(0, at), generation } : null
}
export function extrasFrom(
  parsed: Fields,
  nodes: ReadonlySet<string>,
  edges: ReadonlySet<string>,
  ink: ReadonlySet<string> = new Set(),
): Extras {
  const out = none()
  for (const [key, held] of Object.entries(parsed)) {
    if (!TOP_FIELDS.has(key)) out.top[key] = held
  }
  const own = ownOf(parsed)
  if (own) out.orden = beyond(own, ORDEN_FIELDS) ?? {}
  const unreadIn = (list: unknown, read: ReadonlySet<string>, known?: ReadonlySet<string>) => {
    const unread = new Map<string, Fields>()
    for (const entry of Array.isArray(list) ? list.filter(isRecord) : []) {
      const id = idOf(entry)
      if (id === null) continue
      if (!read.has(id)) {
        if (!unread.has(id)) unread.set(id, entry)
        continue
      }
      const more = known && beyond(entry, known)
      if (more && !out.fields.has(id)) out.fields.set(id, more)
    }
    return unread
  }
  out.nodes = unreadIn(parsed.nodes, nodes, NODE_FIELDS)
  out.edges = unreadIn(parsed.edges, edges, EDGE_FIELDS)
  out.ink = unreadIn(own?.ink, ink)
  out.shapes = unreadIn(own?.shapes, nodes)
  const record = own?.[RECORD]
  const said = isRecord(record) ? Object.fromEntries(carriedNames(Object.entries(record))) : {}
  const now = everyOf(out)
  for (const [name, held] of now) {
    const was = entryOf(said[name])
    const changed = was === null ? isRecord(record) : was.print !== fingerprint(held)
    out.generations.set(name, (was?.generation ?? 0) + (changed ? 1 : 0))
  }
  for (const [name, entry] of Object.entries(said)) {
    if (now.has(name)) continue
    const was = entryOf(entry)
    if (!was) continue
    out.buried.set(name, was.print === null ? was.generation : was.generation + 1)
  }
  return out
}
export const holdsExtras = (extras: Extras | undefined): extras is Extras =>
  !!extras &&
  (extras.buried.size > 0 ||
    LISTS.some(([, list]) => extras[list].size > 0) ||
    [extras.top, extras.orden].some((fields) => Object.keys(fields).length > 0))
export const either = <T>(ours: T, theirs: T): T => (canonical(ours) <= canonical(theirs) ? ours : theirs)
export function mergedExtras(ours: Extras = none(), theirs: Extras = none()): Extras {
  const mine = everyOf(ours)
  const yours = everyOf(theirs)
  const out = none()
  const names = new Set(
    [
      [...mine.keys(), ...ours.buried.keys()],
      [...yours.keys(), ...theirs.buried.keys()],
    ]
      .sort((one, other) => (JSON.stringify(one) < JSON.stringify(other) ? -1 : 1))
      .flat(),
  )
  for (const name of names) {
    const one = mine.get(name)
    const other = yours.get(name)
    const oneAt = mine.has(name) ? (ours.generations.get(name) ?? 0) : -1
    const otherAt = yours.has(name) ? (theirs.generations.get(name) ?? 0) : -1
    const buried = Math.max(ours.buried.get(name) ?? -1, theirs.buried.get(name) ?? -1)
    const value = oneAt === otherAt ? either(one, other) : oneAt > otherAt ? one : other
    const at = Math.max(oneAt, otherAt)
    if (at < 0 || buried > at) {
      if (buried >= 0) out.buried.set(name, buried)
      continue
    }
    out.generations.set(name, at)
    const split = name.indexOf(':')
    const kind = name.slice(0, split)
    const id = name.slice(split + 1)
    const list = LISTS.find(([one]) => one === kind)?.[1]
    if (kind === 'top' || kind === 'orden') out[kind][id] = value
    else if (list && isRecord(value)) out[list].set(id, value)
  }
  return out
}
const TABS = ['', '\t', '\t\t', '\t\t\t']
class Thing {
  constructor(
    readonly id: string,
    readonly text: (more?: Fields) => string,
  ) {}
}
export function things<T extends { readonly id?: unknown }>(depth: number, fields: (one: T) => Fields) {
  const texts = new WeakMap<T, string>()
  return (one: T) =>
    new Thing(String(one.id), (more) => {
      if (more) return printed({ ...fields(one), ...more }, depth)
      let text = texts.get(one)
      if (text === undefined) texts.set(one, (text = printed(fields(one), depth)))
      return text
    })
}
const unread = things<Fields>(2, (one) => one)
const unreadOwn = things<Fields>(3, (one) => one)
const areThings = (value: unknown): value is Thing[] => Array.isArray(value) && value[0] instanceof Thing
const lineAt = (depth: number): string => `\n${TABS[depth] ?? ''}`
const printed = (value: unknown, depth: number): string =>
  JSON.stringify(value, null, '\t').split('\n').join(lineAt(depth))
function piecesOf(value: unknown, depth: number): string[] {
  if (!areThings(value)) return [printed(value, depth)]
  const line = `${lineAt(depth)}\t`
  return [...value.flatMap((one, at) => [at ? ',' : '[', line, one.text()]), lineAt(depth), ']']
}
function section(fields: Fields, depth: number): string[] {
  const lines = Object.entries(fields).flatMap(([key, held], at) => [
    `${at ? ',' : '{'}${lineAt(depth)}${JSON.stringify(key)}: `,
    ...(depth === 1 && key === 'orden' ? section(held as Fields, 2) : piecesOf(held, depth)),
  ])
  return [...lines, lineAt(depth - 1), '}']
}
export const printedFile = (file: Written): string => [...section(file, 1), '\n'].join('')
export interface Written extends Fields {
  nodes: Thing[]
  edges: Thing[]
}
export function withExtras(file: Written, extras: Extras | undefined): Written {
  if (!holdsExtras(extras)) return file
  const { nodes, edges } = file
  const written: Extras = { ...extras, nodes: new Map(), edges: new Map(), fields: new Map() }
  const grown = (one: Thing) => {
    const more = extras.fields.get(one.id)
    return more ? new Thing(one.id, () => one.text(more)) : one
  }
  const placed = new Set(nodes.map((node) => node.id))
  file.nodes = nodes.map(grown)
  for (const [id, node] of extras.nodes) {
    if (placed.has(id)) continue
    file.nodes.push(unread(node))
    placed.add(id)
    written.nodes.set(id, node)
  }
  const joined = new Set(edges.map((edge) => edge.id))
  file.edges = edges.map(grown)
  for (const [id, edge] of extras.edges) {
    if (joined.has(id)) continue
    if (!placed.has(edge.fromNode as string) || !placed.has(edge.toNode as string)) continue
    file.edges.push(unread(edge))
    joined.add(id)
    written.edges.set(id, edge)
  }
  const own = ownOf(file) ?? {}
  for (const key of ['ink', 'shapes'] as const) {
    if (!extras[key].size) continue
    const list = areThings(own[key]) ? own[key] : []
    const there = new Set(list.map((one) => one.id))
    own[key] = [...list, ...[...extras[key].values()].map(unreadOwn).filter((one) => !there.has(one.id))]
  }
  if (Object.keys(own).length) keptOwn(file, own)
  written.top = beyond(extras.top, TOP_FIELDS) ?? {}
  Object.assign(file, written.top)
  for (const [id, more] of extras.fields) if (placed.has(id) || joined.has(id)) written.fields.set(id, more)
  const record: Fields = {}
  for (const [name, held] of everyOf(written)) {
    record[name] = `${fingerprint(held)}.${String(extras.generations.get(name) ?? 0)}`
  }
  for (const [name, generation] of extras.buried) {
    if (!(name in record)) record[name] = `~${String(generation)}`
  }
  const orden = {
    ...ownOf(file),
    ...extras.orden,
    ...(Object.keys(record).length ? { [RECORD]: record } : {}),
  }
  keptOwn(file, Object.keys(orden).length ? orden : null)
  return file
}
export function extrasText(extras: Extras): string {
  const sorted = (map: Map<string, unknown>) => [...map].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  return JSON.stringify({
    top: extras.top,
    orden: extras.orden,
    nodes: sorted(extras.nodes),
    edges: sorted(extras.edges),
    ink: sorted(extras.ink),
    shapes: sorted(extras.shapes),
    fields: sorted(extras.fields),
    generations: sorted(extras.generations),
    buried: sorted(extras.buried),
  })
}
export function extrasRead(text: unknown): Extras {
  if (typeof text !== 'string') return none()
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return none()
  }
  if (!isRecord(parsed)) return none()
  const pairs = (value: unknown) =>
    new Map(
      (Array.isArray(value) ? value : []).filter(
        (one): one is [string, Fields] => Array.isArray(one) && typeof one[0] === 'string' && isRecord(one[1]),
      ),
    )
  const counts = (value: unknown) =>
    new Map(
      carriedNames(
        (Array.isArray(value) ? value : []).filter(
          (one): one is [string, number] =>
            Array.isArray(one) && typeof one[0] === 'string' && Number.isInteger(one[1]),
        ),
      ),
    )
  const own: unknown = parsed.orden ?? parsed.nib
  return {
    top: isRecord(parsed.top) ? parsed.top : {},
    orden: isRecord(own) ? own : {},
    nodes: pairs(parsed.nodes),
    edges: pairs(parsed.edges),
    ink: pairs(parsed.ink),
    shapes: pairs(parsed.shapes),
    fields: pairs(parsed.fields),
    generations: counts(parsed.generations),
    buried: counts(parsed.buried),
  }
}
