import { FIRST_MODE, lastMove, modeIn, movedKeys, movesAfter } from '../../../ai-providers/src/api'
import type { Effort, Mode, Provider } from '../../../ai-providers/src/api'
import { isEffort } from '../chat/effort'
import { asRecord, isNumber, isString, Kept, without } from '../../../platform/src/api'
import { untrack } from 'svelte'

const FIRST_TASK_MODE: Mode = 'auto'
export type TaskTool = 'browser' | 'notes' | 'edits'
export const TASK_TOOLS: readonly TaskTool[] = ['browser', 'notes', 'edits']
export const DEFAULT_ASK = 'Do this todo for me.'
interface Prefs {
  mode: Mode
  task: Mode
  taskAsk: string
  taskOff: TaskTool[]
  efforts: Record<string, Effort>
  last: string | null
  open: Record<string, string>
  rail: boolean
  models: Record<string, string>
  moved: number
}
function only<T>(saved: unknown, is: (value: unknown) => value is T): Record<string, T> {
  const pairs = Object.entries(asRecord(saved))
  return Object.fromEntries(pairs.filter((pair): pair is [string, T] => is(pair[1])))
}
function read(value: unknown): Prefs {
  const saved = asRecord(value)
  const { taskAsk, taskOff, last, moved } = saved
  return {
    mode: modeIn(saved.mode) ?? FIRST_MODE,
    task: modeIn(saved.task) ?? FIRST_TASK_MODE,
    taskAsk: isString(taskAsk) ? taskAsk : '',
    taskOff: TASK_TOOLS.filter((one) => Array.isArray(taskOff) && taskOff.includes(one)),
    efforts: only(saved.efforts, isEffort),
    last: isString(last) ? last : null,
    open: only(saved.open, isString),
    rail: saved.rail !== false,
    models: only(saved.models, isString),
    moved: isNumber(moved) ? moved : 0,
  }
}
const kept = new Kept('orden:ai-sidebar', read)
function caughtUp(prefs: Prefs): Prefs {
  const moves = movesAfter(prefs.moved)
  if (!moves.length) return prefs
  return {
    ...prefs,
    efforts: movedKeys(prefs.efforts, moves),
    models: movedKeys(prefs.models, moves),
    moved: lastMove(moves),
  }
}
function held(): Prefs {
  return caughtUp(untrack(() => kept.value))
}
function remember(make: (prefs: Prefs) => Partial<Prefs>): void {
  kept.change((prefs) => {
    const now = caughtUp(prefs)
    return { ...now, ...make(now) }
  })
}
function modelKey(provider: string, model: string): string {
  return `${provider}/${model}`
}
export function lastMode(): Mode {
  return held().mode
}
export function rememberMode(mode: Mode): void {
  remember(() => ({ mode }))
}
export function taskPrefs(): { mode: Mode; ask: string; off: readonly TaskTool[] } {
  const { task, taskAsk, taskOff } = caughtUp(kept.value)
  return { mode: task, ask: taskAsk, off: taskOff }
}
export function rememberTaskMode(mode: Mode): void {
  remember(() => ({ task: mode }))
}
export function rememberTaskAsk(ask: string): void {
  remember(() => ({ taskAsk: ask.trim() ? ask : '' }))
}
export function rememberTaskUses(tool: TaskTool, on: boolean): void {
  remember(({ taskOff }) => ({ taskOff: [...taskOff.filter((one) => one !== tool), ...(on ? [] : [tool])] }))
}
export function effortFor(provider: string, model: string): Effort {
  return held().efforts[modelKey(provider, model)] ?? 'auto'
}
export function rememberEffort(provider: string, model: string, effort: Effort): void {
  remember(({ efforts }) => ({ efforts: { ...efforts, [modelKey(provider, model)]: effort } }))
}
export function modelFor(provider: Provider): string {
  return held().models[provider.id] ?? provider.model
}
export function rememberModel(provider: string, model: string): void {
  remember(({ models }) => ({ models: { ...models, [provider]: model } }))
}
export function forgetModel(provider: string): void {
  remember(({ models }) => ({ models: without(models, provider) }))
}
export function lastOpen(): { last: string | null; before: readonly string[] } {
  const prefs = held()
  return { last: prefs.last, before: Object.values(prefs.open) }
}
export function rememberOpen(id: string | null): void {
  remember(() => ({ last: id, open: {} }))
}
export function railOpen(): boolean {
  return held().rail
}
export function rememberRail(open: boolean): void {
  remember(() => ({ rail: open }))
}
