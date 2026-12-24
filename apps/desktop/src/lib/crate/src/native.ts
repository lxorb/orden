import { invoke as handedOn } from '@tauri-apps/api/core'
import type { Commands } from './wires'

export { Channel } from '@tauri-apps/api/core'
const ARGS_HEADER = 'Orden-Args'
export type Findable = 'file_stamp' | 'list_snapshots' | 'list_trash'
export type Command = Exclude<keyof Commands, Findable>
export type Gives<K extends keyof Commands> = Commands[K]['gives']
export type Args<K extends keyof Commands> = Commands[K]['args']
export type Sent<K extends keyof Commands> = object extends Args<K> ? [args?: Args<K>] : [args: Args<K>]
export type Invoke = <K extends Command>(command: K, ...args: Sent<K>) => Promise<Gives<K>>
type Loose = Record<string, unknown>
export const asked = <T>(command: string, args?: Loose | Uint8Array): Promise<T> => {
  if (args instanceof Uint8Array || !(args?.bytes instanceof Uint8Array)) return handedOn<T>(command, args)
  const { bytes, ...rest } = args
  return handedOn<T>(command, bytes, {
    headers: { [ARGS_HEADER]: encodeURIComponent(JSON.stringify(rest)) },
  })
}
export const invoke: Invoke = (command, ...[args]) => asked(command, args)
