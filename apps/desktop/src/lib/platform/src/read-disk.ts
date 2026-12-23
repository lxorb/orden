import type { Findable, Found } from '@orden/contracts'
import { invoke } from './tauri'

type Args = Record<string, unknown>
type Call = <T>(command: string, args?: Args) => Promise<T>
export const readDisk = <C extends keyof Findable>(
  command: C,
  args?: Args,
  call: Call = invoke,
): Promise<Found<Findable[C]>> =>
  call<Findable[C] | null | undefined>(command, args).then(
    (value) => (value ? { kind: 'there', value } : { kind: 'gone' }),
    (error: unknown) => ({ kind: 'unread', why: String(error) }),
  )
export async function mustRead<C extends keyof Findable>(
  command: C,
  args?: Args,
  call?: Call,
): Promise<Findable[C] | null> {
  const read = await readDisk(command, args, call)
  if (read.kind === 'unread') throw new Error(read.why)
  return read.kind === 'there' ? read.value : null
}
