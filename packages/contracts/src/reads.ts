export type Read =
  { kind: 'text'; text: string; token?: string } | { kind: 'gone' } | { kind: 'unread'; token?: string }
export type Was = Exclude<Read, { kind: 'gone' }> | 'none'
export type WroteOver = null | 'changed'
export function absurd(never: never): never {
  throw new Error(`no such case: ${JSON.stringify(never)}`)
}
export class ChangedSince extends Error {
  override name = 'ChangedSince'
  constructor(path: string) {
    super(`${path} changed since it was read`)
  }
}
export const wasOf = (read: Read): Was => (read.kind === 'gone' ? 'none' : read)
export const sentWas = (was: Was): 'none' | { token: string | undefined } =>
  was === 'none' ? was : { token: was.token }
