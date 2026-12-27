import { type Invoke as Call, type Read, sentWas, type Took, wasOf } from '@orden/contracts'

type Invoke = (command: string, args: never) => unknown
export const saved = (call: Call, path: string, content: string, more = {}): Promise<Took> =>
  overRead(call, 'write_note', { path, content, ...more })
export async function overRead<T>(
  call: Call,
  command: string,
  args: Record<string, unknown> & { path: string },
): Promise<T> {
  const { path } = args
  const read = await call<Read>('look_note', args)
  const folder = path.slice(0, Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')))
  if (read.kind === 'gone' && folder && command !== 'delete_note')
    await call('create_folder', { ...args, path: folder })
  return call<T>(command, { ...args, was: sentWas(wasOf(read)) })
}
export const tokenOf = (words: string) => `bytes ${words}`
const asked = (invoke: Invoke, command: string, args: unknown) =>
  Promise.resolve().then(() => invoke(command, args as never))
async function looked(invoke: Invoke, args: unknown): Promise<Read> {
  const text = await asked(invoke, 'read_note', args).catch(() => null)
  if (text !== null) return { kind: 'text', text: text as string, token: tokenOf(text as string) }
  const there = await asked(invoke, 'file_there', args).catch(() => true)
  if (typeof there === 'string') return { kind: 'unread', token: there }
  return there ? { kind: 'unread' } : { kind: 'gone' }
}
export const stands = (command: string, at: { is_dir: boolean } | undefined) =>
  at?.is_dir === (command === 'root_there') ? { modified: 1, created: 1, len: 1 } : null
const SAYS_WHAT_IT_TOOK = ['write_note', 'write_bytes', 'delete_note', 'trash_item']
export const freshOf = (args: unknown): string | undefined =>
  (args as { was?: { fresh?: string } } | undefined)?.was?.fresh
export const mustBeOwn = (args: unknown): boolean =>
  (args as { was?: { taken?: string } } | undefined)?.was?.taken === 'refuse'
export function tookOf(command: string, said?: unknown, args: unknown = {}): Took<unknown> {
  if (said instanceof Object && 'took' in said) return said as Took<unknown>
  if (said === 'changed' || (said === null && freshOf(args) !== undefined))
    return { took: false, now: { kind: 'unread' } }
  const { content } = args as { content?: string }
  const now: Read =
    command === 'write_note'
      ? { kind: 'unread', token: tokenOf(content ?? '') }
      : { kind: command === 'write_bytes' ? 'unread' : 'gone' }
  return { took: true, now, ...(said != null && { made: said }) }
}
export function withTook<T extends Invoke>(invoke: T): T {
  const answer = (command: string, args?: unknown) =>
    SAYS_WHAT_IT_TOOK.includes(command)
      ? asked(invoke, command, args).then((said) => tookOf(command, said, args))
      : invoke(command, args as never)
  return answer as unknown as T
}
export function inShort(call: Call) {
  return async <T>(command: string, args?: Record<string, unknown>): Promise<T> => {
    const said = await call<unknown>(command, args)
    if (!(said instanceof Object && 'took' in said)) return said as T
    const { took, made, why } = said as Took<unknown>
    if (why !== undefined) throw new Error(why)
    return (took ? (made ?? null) : 'changed') as T
  }
}
export function withLook<T extends Invoke>(invoke: T): T {
  const answer = (command: string, args?: unknown) =>
    command === 'look_note' ? looked(invoke, args ?? {}) : invoke(command, args as never)
  return withTook(answer as unknown as T)
}
