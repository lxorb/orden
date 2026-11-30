import { offeredHere, SHORTCUTS, shortcuts } from '../../shortcuts/src/api'

export interface Double {
  key: string
  ids: string[]
}
export function doubles(): Double[] {
  const seen = new Set<string>()
  const found: Double[] = []
  for (const one of SHORTCUTS) {
    if (one.scope === 'fixed' || seen.has(one.id) || !offeredHere(one)) continue
    const key = shortcuts.keyFor(one.id)
    if (!key) continue
    const ids = [one, ...shortcuts.conflicts(one.id, key)]
      .filter((each) => offeredHere(each) && !seen.has(each.id))
      .map((each) => each.id)
    if (ids.length < 2) continue
    for (const id of ids) seen.add(id)
    found.push({ key, ids })
  }
  return found
}
