export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
export const bytesOf = (text: string): number => new TextEncoder().encode(text).length
export function changesIn<Change>(
  body: unknown,
  changeOf: (value: unknown) => Change | null,
  most: number,
): Change[] | null {
  if (!isRecord(body) || !Array.isArray(body.changes) || body.changes.length > most) return null
  const changes = body.changes.flatMap((one) => changeOf(one) ?? [])
  return changes.length === body.changes.length ? changes : null
}
export function pageIn<Change>(body: unknown, list: string, changeOf: (value: unknown) => Change | null) {
  if (!isRecord(body)) return null
  const { [list]: sent, cursor, more } = body
  if (!Array.isArray(sent) || typeof cursor !== 'number' || !Number.isInteger(cursor)) return null
  const read = sent.flatMap((one: unknown) => {
    const change = changeOf(one)
    if (!change || !isRecord(one) || typeof one.seq !== 'number' || typeof one.at !== 'number') return []
    return [{ ...change, seq: one.seq, at: one.at }]
  })
  return { read, cursor, more: more === true }
}
