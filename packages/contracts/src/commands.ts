import { lateParts } from './loading'
import type { CommandExtension } from './shell'

type Runs = Readonly<Record<string, () => void>>
const loads = new Map<string, () => Promise<Runs>>()
function held(key: string, load: () => Promise<Runs>): () => void {
  loads.set(key, load)
  return () => {
    if (loads.get(key) === load) loads.delete(key)
  }
}
export const registerCommands = (space: `${string}.`, load: () => Promise<Runs>): (() => void) => held(space, load)
export const registerCommand = (id: string, load: () => Promise<() => void>): (() => void) =>
  held(id, async () => ({ [id]: await load() }))
export async function runCommand(id: string): Promise<boolean> {
  const load = loads.get(id) ?? loads.get(id.slice(0, id.indexOf('.') + 1))
  const run = load ? (await load().catch(() => null))?.[id] : undefined
  if (!run) return false
  run()
  return true
}
export type CommandPlace =
  'send' | 'web' | 'agent-undo' | 'export-picker' | 'export' | 'record' | 'ai-accounts' | 'rewrite' | 'transcribe'
export type CommandRows = (view: object | undefined) => readonly CommandExtension[]
const rows = lateParts<CommandPlace, CommandRows>()
export const registerCommandRows = rows.register
export const commandRowsLoaded = rows.loadAll
export const commandRows = (place: CommandPlace, view?: object): readonly CommandExtension[] =>
  rows.now(place)?.(view) ?? []
