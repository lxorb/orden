import type { Findable, Found } from '@orden/contracts'
import { invoke, isNative } from './tauri'

export type Standing = Found<never>['kind']
export async function onDisk(path: string): Promise<Standing> {
  const asked = (command: string) =>
    invoke<unknown>(command, { path }).then(
      (said): Standing => (said ? 'there' : 'gone'),
      (): Standing => 'unread',
    )
  if (!isNative) return asked('path_exists')
  if ((await asked('file_stamp')) === 'there') return 'there'
  const any = await asked('file_there')
  return any === 'there' && (await asked('root_there')) !== 'there' ? 'unread' : any
}
export async function takenOnDisk(path: string): Promise<boolean> {
  const stands = await onDisk(path)
  if (stands === 'unread') throw new Error(`${path} could not be read`)
  return stands === 'there'
}
export const VAULT_MARK = '.vault.json'
export const VAULT_FILES = [VAULT_MARK, '.obsidian/app.json', '.obsidian/core-plugins.json', '.obsidian/workspace.json']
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
