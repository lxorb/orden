export type Read = { kind: 'text'; text: string } | { kind: 'gone' } | { kind: 'unread' }
export function absurd(never: never): never {
  throw new Error(`no such case: ${JSON.stringify(never)}`)
}
