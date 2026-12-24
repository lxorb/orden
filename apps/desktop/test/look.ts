import { type Invoke as Call, type Read, sentWas, wasOf } from '@orden/contracts'

type Invoke = (command: string, args: never) => unknown
export async function saved(call: Call, path: string, content: string, more = {}): Promise<unknown> {
  const read = await call<Read>('look_note', { path, ...more })
  const folder = path.slice(0, Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')))
  if (read.kind === 'gone' && folder) await call('create_folder', { path: folder, ...more })
  return call('write_note', { path, content, was: sentWas(wasOf(read)), ...more })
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
