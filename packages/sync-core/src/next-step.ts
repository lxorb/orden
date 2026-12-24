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

export function nextStep(
  on: ReadonlyMap<string, Place>,
  wanted: ReadonlyMap<string, Place | 'bin'>,
  key: (name: string) => string,
): Step | { do: 'rest'; stuck: ReadonlyMap<string, Stuck> } {
  const found = (is: (one: Place, id: string) => boolean) => {
    for (const [id, one] of on) if (is(one, id)) return id
    return undefined
  }
  const above = (id: string | null) => {
    const out: string[] = []
    for (let up = id; up !== null; up = on.get(up)?.in ?? null) out.push(up)
    return out
  }
  function toward(id: string): Step | Stuck | 'unsaid' | 'home' {
    const here = on.get(id)
    const to = wanted.get(id)
    if (to === undefined) return 'unsaid'
    if (to === 'bin') {
      if (!here) return 'home'
      const child = found((one) => one.in === id)
      return child === undefined ? { do: 'bin', id } : { by: child, why: 'holds' }
    }
    if (here ? here.in === to.in && here.name === to.name : !to.folder) return 'home'
    if (to.in !== null && !on.has(to.in)) return { by: to.in, why: 'room' }
    const way = above(to.in)
    if (way.includes(id)) {
      const leaves = way.find((one) => {
        const goes = wanted.get(one)
        return typeof goes !== 'object' || goes.in !== on.get(one)?.in
      })
      return { by: leaves ?? id, why: 'inside' }
    }
    const name = key(to.name)
    const holder = found((one, other) => other !== id && one.in === to.in && key(one.name) === name)
    if (holder !== undefined) return { by: holder, why: 'taken' }
    return { do: here ? 'carry' : 'make', id, in: to.in, name: to.name }
  }
  function aside(id: string): Step {
    const { in: room, name: was } = on.get(id) ?? { in: null, name: id }
    const end = Array.from(was).slice(-ASIDE_KEEPS).join('')
    for (let n = 1; ; n += 1) {
      const name = `moving ${String(n)} ${end}`
      if (found((one) => one.in === room && key(one.name) === key(name)) === undefined)
        return { do: 'carry', id, in: room, name }
    }
  }
  const stuck = new Map<string, Stuck>()
  for (const id of wanted.keys()) {
    const trail: Stuck[] = []
    for (let at = id; ;) {
      const say = toward(at)
      if (say === 'home' && at === id) break
      if (say === 'home' || say === 'unsaid') {
        stuck.set(id, { why: trail[0]?.why ?? 'room', by: at })
        break
      }
      if ('do' in say) return say
      const ring = say.by === id ? 0 : trail.findIndex((one) => one.by === say.by) + 1
      trail.push(say)
      at = say.by
      if (!ring && at !== id) continue
      const holder = trail.slice(ring).find((one) => one.why === 'taken')
      if (holder) return aside(holder.by)
      stuck.set(id, say)
      break
    }
  }
  return { do: 'rest', stuck }
}
