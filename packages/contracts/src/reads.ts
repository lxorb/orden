export type Token = string | (() => string)
export type Read =
  | { kind: 'text'; text: string; token?: Token; modified?: number | undefined }
  | { kind: 'gone' }
  | { kind: 'unread'; token?: Token; modified?: number | undefined }
export type Found<T> = { kind: 'there'; value: T } | { kind: 'gone' } | { kind: 'unread'; why: string }
export interface Findable {
  file_stamp: { modified: number; created?: number; len: number }
  list_snapshots: { taken_at: number; size: number; path: string }[]
  list_trash: {
    id: string
    kind: string
    name: string
    from: string
    trashedAt: number
    arrived?: boolean
    of?: string
  }[]
}
type NoAnswer = ReturnType<() => void>
export interface Invoke<Args = Record<string, unknown>> {
  <T>(command: keyof Findable, args?: Args): T extends never ? T : NoAnswer
  <T>(command: string, args?: Args): Promise<T>
}
export type Was = Exclude<Read, { kind: 'gone' }> | 'none'
export interface Took<T = string> {
  took: boolean | null
  now: Read
  made?: T
  why?: string
}
export function absurd(never: never): never {
  throw new Error(`no such case: ${JSON.stringify(never)}`)
}
export const BUSY = 'another change to this space has not come back yet, so this one was not made: try again'
export class ChangedSince extends Error {
  override name = 'ChangedSince'
  constructor(path: string) {
    super(`${path} changed since it was read`)
  }
}
class NotTaken extends Error {
  override name = 'NotTaken'
  override toString() {
    return this.message
  }
}
export function tookOr<T>(answer: Took<T>): Took<T> | null {
  if (answer.took) return answer
  if (answer.why !== undefined) throw new NotTaken(answer.why)
  if (answer.took === false) return null
  throw new NotTaken('it is not known whether this was done')
}
export function mustTake<T>(path: string, answer: Took<T>): Took<T> {
  const took = tookOr(answer)
  if (took) return took
  throw new ChangedSince(path)
}
export const wasOf = (read: Read): Was => (read.kind === 'gone' ? 'none' : read)
export const sentWas = (was: Was): 'none' | { token: Token | undefined } =>
  was === 'none' ? was : { token: was.token }
export const tokenFor = (file: string, contents: string): string => `${file}.${contents}`
export async function contentsOf(read: Read, digest: (words: string) => Promise<string>): Promise<string | null> {
  if (read.kind === 'gone' || read.token === undefined) return null
  if (typeof read.token === 'function') return digest(read.token())
  return read.token.includes('.') ? read.token.slice(read.token.indexOf('.') + 1) : null
}
type Fields = Record<string, unknown>
export const unlike = (one: Fields | null, other: Fields | null): string[] =>
  Object.keys({ ...one, ...other }).filter((key) => JSON.stringify(one?.[key]) !== JSON.stringify(other?.[key]))
export function turned<Value extends Fields>(now: Value | null, from: Value | null, to: Value | null): Value | null {
  const since = unlike(now, from)
  if (!since.length) return to
  if (!now || !from || !to) return now
  const back = unlike(from, to).filter((key) => !since.includes(key))
  return { ...now, ...Object.fromEntries(back.map((key) => [key, to[key]])) }
}
