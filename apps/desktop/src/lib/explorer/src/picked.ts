export interface Picked {
  names: ReadonlySet<string>
  cursor: string | null
  anchor: string | null
}
export const NOTHING: Picked = { names: new Set(), cursor: null, anchor: null }
export type How = 'one' | 'range' | 'toggle' | 'move'
export function pickedAt(from: Picked, names: readonly string[], name: string, how: How): Picked {
  switch (how) {
    case 'one':
      return { names: new Set([name]), cursor: name, anchor: name }
    case 'move':
      return { ...from, cursor: name }
    case 'toggle': {
      const next = new Set(from.names)
      if (!next.delete(name)) next.add(name)
      return { names: next, cursor: name, anchor: name }
    }
    case 'range': {
      const anchor = from.anchor ?? from.cursor ?? name
      const [low = -1, high = -1] = [names.indexOf(anchor), names.indexOf(name)].sort((one, other) => one - other)
      if (low < 0) return pickedAt(from, names, name, 'one')
      return { names: new Set(names.slice(low, high + 1)), cursor: name, anchor }
    }
  }
}
export const pickedOnly = (names: readonly string[]): Picked => ({
  names: new Set(names),
  cursor: names.at(-1) ?? null,
  anchor: names[0] ?? null,
})
export const pickedAll = (from: Picked, names: readonly string[]): Picked => ({
  names: new Set(names),
  cursor: from.cursor ?? names[0] ?? null,
  anchor: from.anchor,
})
export function pickedAfter(
  from: Picked,
  before: readonly string[],
  names: readonly string[],
  rename: (name: string) => string | null = (name) => name,
): Picked {
  const here = new Set(names)
  const now = (name: string | null) => {
    const to = name === null ? null : rename(name)
    return to !== null && here.has(to) ? to : null
  }
  const at = from.cursor === null ? -1 : before.indexOf(from.cursor)
  const near = () =>
    [...before.slice(at + 1), ...before.slice(0, Math.max(0, at)).reverse()].find((one) => here.has(one))
  return {
    names: new Set([...from.names].flatMap((one) => now(one) ?? [])),
    cursor: now(from.cursor) ?? (at < 0 ? null : (near() ?? null)),
    anchor: now(from.anchor),
  }
}
