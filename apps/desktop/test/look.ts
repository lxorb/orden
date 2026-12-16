import type { Read } from '@orden/contracts'

type Invoke = (command: string, args: never) => unknown
const asked = (invoke: Invoke, command: string, args: unknown) =>
  Promise.resolve().then(() => invoke(command, args as never))
async function looked(invoke: Invoke, args: unknown): Promise<Read> {
  const text = await asked(invoke, 'read_note', args).catch(() => null)
  if (text !== null) return { kind: 'text', text: text as string }
  return (await asked(invoke, 'file_there', args).catch(() => true)) ? { kind: 'unread' } : { kind: 'gone' }
}
export function withLook<T extends Invoke>(invoke: T): T {
  const answer = (command: string, args?: unknown) =>
    command === 'look_note' ? looked(invoke, args ?? {}) : invoke(command, args as never)
  return answer as unknown as T
}
