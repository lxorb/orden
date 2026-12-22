import type { Effort } from '../../../ai-providers/src/api'
import { isEffort } from '../chat/effort'
import type { Provider } from '../../../ai-providers/src/api'
import { FIRST_MODE, lastMove, type Mode, modeIn, movedKeys, movesAfter } from '../../../ai-providers/src/api'
import { isNumber, isRecord, isString, Kept } from '../../../platform/src/api'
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
function read(saved: unknown): Prefs {
  const out: Prefs = {
    mode: FIRST_MODE,
    task: FIRST_TASK_MODE,
    taskAsk: '',
    taskOff: [],
    efforts: {},
    last: null,
    open: {},
    rail: true,
    models: {},
    moved: 0,
  }
  if (!isRecord(saved)) return out
  if (saved.rail === false) out.rail = false
  if (isNumber(saved.moved)) out.moved = saved.moved
  out.mode = modeIn(saved.mode) ?? FIRST_MODE
  out.task = modeIn(saved.task) ?? FIRST_TASK_MODE
  if (isString(saved.taskAsk)) out.taskAsk = saved.taskAsk
  if (Array.isArray(saved.taskOff)) {
    out.taskOff = TASK_TOOLS.filter((one) => (saved.taskOff as unknown[]).includes(one))
  }
  if (isRecord(saved.efforts)) {
    for (const [model, effort] of Object.entries(saved.efforts)) {
      if (isEffort(effort)) out.efforts[model] = effort
    }
  }
  if (isString(saved.last)) out.last = saved.last
  if (isRecord(saved.open)) {
    for (const [space, id] of Object.entries(saved.open)) if (isString(id)) out.open[space] = id
  }
  if (isRecord(saved.models)) {
    for (const [provider, model] of Object.entries(saved.models)) {
      if (isString(model)) out.models[provider] = model
    }
  }
  return out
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
export function taskMode(): Mode {
  return held().task
}
export function rememberTaskMode(mode: Mode): void {
  remember(() => ({ task: mode }))
}
export function taskAsk(): string {
  return held().taskAsk
}
export function rememberTaskAsk(words: string): void {
  remember(() => ({ taskAsk: words.trim() ? words : '' }))
}
export function taskUses(tool: TaskTool): boolean {
  return !held().taskOff.includes(tool)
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
