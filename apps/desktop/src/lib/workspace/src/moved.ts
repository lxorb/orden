import {
  forget,
  isRecord,
  keep,
  keepTogether,
  stored,
  type StoredKey,
  storedKeys,
  storedText,
  invoke,
  isMobile,
} from '../../platform/src/api'
import { noteRootsMoved, ROOTS_MOVED } from './roots-moved'
import { moveEnds, MOVING, movingToo } from './moves'
import { readSession } from '../../session/src/api'

export const SPACES_ROOT = 'orden:spaces-root'
function parentOf(path: string): string {
  const cut = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'))
  return cut > 0 ? path.slice(0, cut) : path
}
export function formerRoot(written: string | null, roots: readonly string[]): string | null {
  if (written) return written
  if (!roots.length) return null
  const parents = new Set(roots.map(parentOf))
  return parents.size === 1 ? ([...parents][0] ?? null) : null
}
export function hasMoved(
  was: string | null,
  now: string,
  roots: readonly string[],
  listed: readonly string[],
): was is string {
  if (!was || was === now || !roots.length) return false
  const there = new Set(listed)
  return roots.every((root) => root.startsWith(was) && there.has(now + root.slice(was.length)))
}
export function rebased(text: string, was: string, now: string): string {
  const escape = (path: string) => JSON.stringify(path).slice(1, -1)
  const under = (from: string, to: string, value: string) =>
    value.replaceAll(`${from}/`, `${to}/`).replaceAll(`${from}\\`, `${to}\\`).replaceAll(`"${from}"`, `"${to}"`)
  const plain = under(was, now, text)
  return escape(was) === was ? plain : under(escape(was), escape(now), plain)
}
function pathMoved(text: string, was: string, now: string): string {
  if (text === was) return now
  return text.replaceAll(`${was}/`, `${now}/`).replaceAll(`${was}\\`, `${now}\\`)
}
export function joined(moved: unknown, there: unknown): unknown {
  if (Array.isArray(moved) && Array.isArray(there)) {
    const before: unknown[] = there
    const seen = new Set(before.map((one) => JSON.stringify(one)))
    return [...before, ...(moved as unknown[]).filter((one) => !seen.has(JSON.stringify(one)))]
  }
  if (!isRecord(moved) || !isRecord(there)) return there
  const out: Record<string, unknown> = { ...moved }
  for (const [key, value] of Object.entries(there)) {
    out[key] = key in moved ? joined(moved[key], value) : value
  }
  return out
}
function valueMoved(value: unknown, was: string, now: string): unknown {
  if (typeof value === 'string') return pathMoved(value, was, now)
  if (Array.isArray(value)) {
    const kept = (value as unknown[]).map((one) => ({ one, moved: valueMoved(one, was, now) }))
    const there = new Set(kept.filter(({ one, moved }) => one === moved).map(({ one }) => JSON.stringify(one)))
    return kept.filter(({ one, moved }) => one === moved || !there.has(JSON.stringify(moved))).map(({ moved }) => moved)
  }
  if (!isRecord(value)) return value
  const out: Record<string, unknown> = {}
  const movedKeys: [string, unknown][] = []
  for (const [key, one] of Object.entries(value)) {
    const after = pathMoved(key, was, now)
    const moved = valueMoved(one, was, now)
    if (after === key) out[key] = moved
    else movedKeys.push([after, moved])
  }
  for (const [key, moved] of movedKeys) {
    out[key] = key in out ? joined(moved, out[key]) : moved
  }
  return out
}
export function restated(text: string, was: string, now: string): string {
  if (!text.includes(was) && !text.includes(JSON.stringify(was).slice(1, -1))) return text
  let value: unknown
  try {
    value = JSON.parse(text) as unknown
  } catch {
    return rebased(text, was, now)
  }
  const moved = JSON.stringify(valueMoved(value, was, now))
  return moved === JSON.stringify(value) ? text : moved
}
export function restate(was: string, now: string, also: readonly (readonly [StoredKey, string])[] = []): number {
  const moved = new Map<StoredKey, string>()
  for (const key of storedKeys()) {
    if (!key.startsWith('orden:') || key === SPACES_ROOT || key === ROOTS_MOVED || key === MOVING) continue
    const text = storedText(key)
    const said = text === null ? null : restated(text, was, now)
    if (said !== null && said !== text) moved.set(key as StoredKey, said)
  }
  const moving = movingToo(restated(storedText(MOVING) ?? '[]', was, now), { from: was, to: now, kind: 'space' })
  keepTogether(new Map([...moved, [MOVING, moving], ...also]))
  return moved.size
}
export function settleRoot(now: string, roots: readonly string[], listed: readonly string[]): string | null {
  const written = storedText(SPACES_ROOT)
  const was = formerRoot(written, roots)
  if (hasMoved(was, now, roots, listed)) {
    try {
      restate(was, now, [[SPACES_ROOT, now]])
      return was
    } catch {
      forget(SPACES_ROOT)
      return null
    }
  }
  if (written !== now) keep(SPACES_ROOT, now)
  return null
}
export async function spacesMoved(): Promise<boolean> {
  if (!isMobile) return false
  const roots = readSession(stored('orden:workspace'))?.spaces.map((space) => space.root) ?? []
  try {
    const [now, listed] = await Promise.all([invoke('spaces_root'), invoke('list_spaces')])
    const was = settleRoot(
      now,
      roots,
      listed.map((one) => one.path),
    )
    if (was === null) return false
    await moveEnds([{ from: was, to: now, kind: 'space' }])
    noteRootsMoved([{ from: was, to: now }])
    return true
  } catch {
    return false
  }
}
