export type Read =
  { kind: 'text'; text: string; token?: string } | { kind: 'gone' } | { kind: 'unread'; token?: string }
export function absurd(never: never): never {
  throw new Error(`no such case: ${JSON.stringify(never)}`)
}
export class ChangedSince extends Error {
  override name = 'ChangedSince'
  constructor(path: string) {
    super(`${path} changed since sync looked at it`)
  }
}
const lines = (text: string) => text.replace(/\r\n?/g, '\n')
export function asSeen(now: Read, was: Read): boolean {
  if (now.kind === 'text') return was.kind === 'text' && lines(now.text) === lines(was.text)
  return now.kind === 'gone' && was.kind === 'gone'
}
