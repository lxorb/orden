import { untrack } from 'svelte'
import { isBoolean, isNumber, isRecord, Kept, recordOf } from '../../../platform/src/api'
import { isEffort } from './effort'
import { lastMove, movedKeys, movesAfter, type Effort } from '../../../ai-providers/src/api'

export interface Learnt {
  refused?: Effort[]
  window?: number
  reasons?: boolean
  perMessage?: boolean
  tools?: boolean
}
function cleaned(value: Record<string, unknown>): Learnt {
  const out: Learnt = {}
  if (Array.isArray(value.refused)) out.refused = value.refused.filter(isEffort)
  if (isNumber(value.window) && value.window > 0) out.window = value.window
  if (isBoolean(value.reasons)) out.reasons = value.reasons
  if (isBoolean(value.perMessage)) out.perMessage = value.perMessage
  if (isBoolean(value.tools)) out.tools = value.tools
  return out
}
type Models = Record<string, Learnt | number>
function read(saved: unknown): Models {
  const models = Object.entries(recordOf(saved, isRecord)).map(([key, one]) => [key, cleaned(one)] as const)
  return { ...Object.fromEntries(models), moved: isRecord(saved) && isNumber(saved.moved) ? saved.moved : 0 }
}
const kept = new Kept('orden:ai-chat', read)
function caughtUp(models: Models): Models {
  const moves = movesAfter(Number(models.moved))
  return moves.length ? { ...movedKeys(models, moves), moved: lastMove(moves) } : models
}
function of(models: Models, key: string): Learnt {
  const one = models[key]
  return typeof one === 'object' ? one : {}
}
export function learnt(provider: string, model: string): Learnt {
  return of(caughtUp(untrack(() => kept.value)), `${provider}/${model}`)
}
export function learn(provider: string, model: string, change: Learnt): void {
  const key = `${provider}/${model}`
  kept.change((held) => {
    const models = caughtUp(held)
    const before = of(models, key)
    const refused = [...new Set([...(before.refused ?? []), ...(change.refused ?? [])])]
    return { ...models, [key]: { ...before, ...change, ...(refused.length ? { refused } : {}) } }
  })
}
export function forgetLearnt(): void {
  kept.change(() => ({ moved: 0 }))
}
