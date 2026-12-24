function fieldsOf(one: unknown): Record<string, unknown> | null {
  if (typeof one !== 'object' || one === null) return null
  if (one instanceof Map) return Object.fromEntries(one) as Record<string, unknown>
  const kind = Object.getPrototypeOf(one) as object | null
  return kind === null || kind === Object.prototype ? (one as Record<string, unknown>) : null
}
export function equal(one: unknown, other: unknown, within = 0): boolean {
  if (one === other) return true
  if (within && typeof one === 'number' && typeof other === 'number') return Math.abs(one - other) <= within
  if (Array.isArray(one) && Array.isArray(other))
    return one.length === other.length && one.every((item, at) => equal(item, other[at], within))
  const ours = fieldsOf(one)
  const theirs = fieldsOf(other)
  if (!ours || !theirs) return false
  return (
    Object.keys(ours).every((key) => equal(ours[key], theirs[key], within)) &&
    Object.keys(theirs).every((key) => Object.hasOwn(ours, key) || theirs[key] === undefined)
  )
}
