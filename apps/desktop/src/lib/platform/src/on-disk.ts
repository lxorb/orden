import type { Found } from '@orden/contracts'
import type { Args, Findable, Gives, Invoke } from '../../crate/src/api'
import { invoke, isNative } from './tauri'

export type Standing = Found<never>['kind']
export async function onDisk(path: string, raw = false): Promise<Standing> {
  const asked = (command: string) =>
    (invoke as (command: string, args: object) => Promise<unknown>)(command, { path, ...(raw && { raw }) }).then(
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
export const readDisk = <K extends Findable>(
  command: K,
  args?: Args<K>,
  call: Invoke = invoke,
): Promise<Found<NonNullable<Gives<K>>>> =>
  (call as (command: K, args?: Args<K>) => Promise<Gives<K> | undefined>)(command, args).then(
    (value) => (value ? { kind: 'there', value } : { kind: 'gone' }),
    (error: unknown) => ({ kind: 'unread', why: String(error) }),
  )
export async function mustRead<K extends Findable>(
  command: K,
  args?: Args<K>,
  call?: Invoke,
): Promise<NonNullable<Gives<K>> | null> {
  const read = await readDisk(command, args, call)
  if (read.kind === 'unread') throw new Error(read.why)
  return read.kind === 'there' ? read.value : null
}
