import { lateParts, type Once, onceLoaded, pressLoaded, type When } from './loading'
import type { CommandExtension } from './shell'

type Runs = Readonly<Record<string, () => void>>
const loads = new Map<string, Once<Runs>>()
function held(key: string, load: () => Promise<Runs>, when?: When): () => void {
  const once = onceLoaded(load, when)
  loads.set(key, once)
  return () => {
    if (loads.get(key) === once) loads.delete(key)
  }
}
export const registerCommands = (space: `${string}.`, load: () => Promise<Runs>, when?: When): (() => void) =>
  held(space, load, when)
export const registerCommand = (id: string, load: () => Promise<() => void>, when?: When): (() => void) =>
  held(id, async () => ({ [id]: await load() }), when)
export async function runCommand(id: string): Promise<boolean> {
  const load = loads.get(id) ?? loads.get(id.slice(0, id.indexOf('.') + 1))
  const run = load ? (await pressLoaded(load).catch(() => null))?.[id] : undefined
  if (!run) return false
  run()
  return true
}
export type CommandPlace =
  'send' | 'web' | 'agent-undo' | 'export-picker' | 'export' | 'record' | 'ai-accounts' | 'rewrite' | 'transcribe'
type CommandRows = (view: object | undefined) => readonly CommandExtension[]
const rows = lateParts<CommandPlace, CommandRows>()
export const registerCommandRows = rows.register
export const commandRowsLoaded = rows.loadAll
export const commandRows = (place: CommandPlace, view?: object): readonly CommandExtension[] =>
  rows.now(place)?.(view) ?? []
