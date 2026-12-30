const MOST_KINDS = 32
const KIND = /^[a-z][a-z-]{0,23}$/
export function kindsIn(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined
  const words = value.filter((one): one is string => typeof one === 'string' && KIND.test(one))
  return [...new Set(words)].slice(0, MOST_KINDS)
}
