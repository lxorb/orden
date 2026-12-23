import type { Findable, Found } from '@orden/contracts'
import { invoke, isNative } from './tauri'

export async function onDisk(path: string): Promise<boolean> {
  if (isNative) {
    if (await invoke<unknown>('file_stamp', { path }).catch(() => null)) return true
    return invoke<{ is_dir?: boolean } | null>('read_tree', { root: path }).then(
      (tree) => tree?.is_dir === true,
      () => false,
    )
  }
  return (await invoke<unknown>('path_exists', { path }).catch(() => false)) === true
}
export const VAULT_MARK = '.vault.json'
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
