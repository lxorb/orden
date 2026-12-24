import { type Invoke as Call, type Read, sentWas, wasOf } from '@orden/contracts'

type Invoke = (command: string, args: never) => unknown
export const saved = (call: Call, path: string, content: string, more = {}): Promise<unknown> =>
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
export function withLook<T extends Invoke>(invoke: T): T {
  const answer = (command: string, args?: unknown) =>
    command === 'look_note' ? looked(invoke, args ?? {}) : invoke(command, args as never)
  return answer as unknown as T
}
