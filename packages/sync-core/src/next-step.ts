export interface Place {
  in: string | null
  name: string
  folder: boolean
}
export type Step = { do: 'make' | 'carry'; id: string; in: string | null; name: string } | { do: 'bin'; id: string }
export interface Stuck {
  why: 'taken' | 'holds' | 'inside' | 'room'
  by: string
}
const ASIDE_KEEPS = 40

class Spots {
  private readonly rooms = new Map<string | null, Map<string, Place>>()
  private readonly named = new Map<string | null, Map<string, Set<string>>>()
  constructor(private readonly key: (name: string) => string) {}
  add(id: string, place: Place): void {
    const room = this.rooms.get(place.in)
    if (room) room.set(id, place)
    else this.rooms.set(place.in, new Map([[id, place]]))
    this.enters(this.named.get(place.in), id, place)
  }
  drop(id: string, place: Place): void {
    if (!this.rooms.get(place.in)?.delete(id)) return
    this.named.get(place.in)?.get(this.key(place.name))?.delete(id)
  }
  at(room: string | null, name: string): readonly string[] {
    const ids = this.rooms.get(room)
    if (!ids) return []
    let names = this.named.get(room)
    if (!names) {
      names = new Map<string, Set<string>>()
      this.named.set(room, names)
      for (const [id, place] of ids) this.enters(names, id, place)
    }
    return [...(names.get(this.key(name)) ?? [])]
  }
  inside(room: string): ReadonlyMap<string, Place> {
    return this.rooms.get(room) ?? new Map<string, Place>()
  }
  private enters(names: Map<string, Set<string>> | undefined, id: string, place: Place) {
    if (!names) return
    const key = this.key(place.name)
    names.set(key, (names.get(key) ?? new Set()).add(id))
  }
}
export class Layout {
  private readonly places = new Map<string, Place>()
  private readonly goals = new Map<string, Place | 'bin'>()
  private readonly notHome = new Set<string>()
  private readonly lying: Spots
  private readonly going: Spots
  private freed: readonly string[] = []
  readonly on: ReadonlyMap<string, Place> = this.places
  readonly wanted: ReadonlyMap<string, Place | 'bin'> = this.goals
  constructor(key: (name: string) => string) {
    this.lying = new Spots(key)
    this.going = new Spots(key)
  }
  lies(id: string, at?: Place): void {
    const was = this.places.get(id)
    if (was) {
      this.lying.drop(id, was)
      this.freed = this.going.at(was.in, was.name)
    }
    if (at) {
      this.lying.add(id, at)
      this.places.set(id, at)
      for (const one of this.going.at(at.in, at.name)) if (this.notHome.delete(one)) this.notHome.add(one)
    } else this.places.delete(id)
    this.compares(id)
  }
  wants(id: string, to?: Place | 'bin'): void {
    if (to) this.goals.set(id, to)
    else this.goals.delete(id)
    this.compares(id)
  }
  becomes(id: string, other: string): void {
    const at = this.places.get(id)
    for (const [child, place] of [...this.lying.inside(id)]) this.lies(child, { ...place, in: other })
    this.lies(id)
    this.lies(other, at)
  }
  isAway(id: string): boolean {
    return this.notHome.has(id)
  }
  *away(): Iterable<string> {
    yield* this.freed
    yield* this.notHome
  }
  at(room: string | null, name: string): readonly string[] {
    return this.lying.at(room, name)
  }
  inside(room: string): ReadonlyMap<string, Place> {
    return this.lying.inside(room)
  }
  above(id: string | null): string[] {
    const out: string[] = []
    for (let up = id; up !== null; up = this.places.get(up)?.in ?? null) out.push(up)
    return out
  }
  private compares(id: string) {
    const [here, to] = [this.places.get(id), this.goals.get(id)]
    const place = typeof to === 'object' ? to : undefined
    const away = here ? to && (here.in !== place?.in || here.name !== place.name) : place?.folder
    if (away) this.notHome.add(id)
    else this.notHome.delete(id)
    if (away && place) this.going.add(id, place)
  }
}

export function nextStep(layout: Layout): Step | { do: 'rest'; stuck: ReadonlyMap<string, Stuck> } {
  const { on, wanted } = layout
  function toward(id: string): Step | Stuck | undefined {
    const to = wanted.get(id)
    if (!to || !layout.isAway(id)) return undefined
    if (to === 'bin') {
      const [child] = layout.inside(id).keys()
      return child === undefined ? { do: 'bin', id } : { by: child, why: 'holds' }
    }
    if (to.in !== null && !on.has(to.in)) return { by: to.in, why: 'room' }
    const way = layout.above(to.in)
    if (way.includes(id)) {
      const leaves = way.find((one) => {
        const goes = wanted.get(one)
        return typeof goes !== 'object' || goes.in !== on.get(one)?.in
      })
      return { by: leaves ?? id, why: 'inside' }
    }
    const holder = layout.at(to.in, to.name).find((other) => other !== id)
    if (holder !== undefined) return { by: holder, why: 'taken' }
    return { do: on.has(id) ? 'carry' : 'make', id, in: to.in, name: to.name }
  }
  function aside(id: string): Step {
    const { in: room, name: was } = on.get(id) ?? { in: null, name: id }
    const end = Array.from(was).slice(-ASIDE_KEEPS).join('')
    let n = 1
    while (layout.at(room, `moving ${String(n)} ${end}`).length) n += 1
    return { do: 'carry', id, in: room, name: `moving ${String(n)} ${end}` }
  }
  const stuck = new Map<string, Stuck>()
  for (const id of layout.away()) {
    const trail = new Map<string, Stuck>()
    for (let at = id; ;) {
      const say = stuck.has(at) ? undefined : toward(at)
      if (say && 'do' in say) return say
      if (!say) {
        const by = stuck.get(at)?.by ?? at
        for (const [one, { why }] of trail) stuck.set(one, { why, by })
        break
      }
      trail.set(at, say)
      at = say.by
      if (!trail.has(at)) continue
      const ring = [...trail.values()].slice([...trail.keys()].indexOf(at))
      const holder = ring.find((one) => one.why === 'taken')
      if (holder) return aside(holder.by)
      for (const [one, why] of trail) stuck.set(one, why)
      break
    }
  }
  return { do: 'rest', stuck }
}
