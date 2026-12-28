import type { AutoCompact, Usage } from '../../ai-providers/src/api'
import { keep, region, storedText } from '../../platform/src/api'
import { prompt } from '../../ui-kit/src/api'
import { compactsAt, filled } from './chat/usage'
import { tokens } from './store/numbers'

const KEY = 'orden:ai-switch-asks'
export const ASK_FROM = 4_000
export interface SwitchCost {
  tokens: number
  compacts: boolean
}
export function switchCost(
  usage: Usage,
  from: { provider: string; model: string },
  to: { provider: string; model: string; window: number | null },
  auto: AutoCompact = 'auto',
): SwitchCost | null {
  if (from.provider === to.provider && from.model === to.model) return null
  const context = filled(usage)
  if (context < ASK_FROM) return null
  const at = compactsAt(to.window, auto)
  return { tokens: context, compacts: at !== null && context >= at }
}
export async function maySwitch(cost: SwitchCost, name: string): Promise<boolean> {
  if (storedText(KEY) === 'never') return true
  const detail = [
    `The next message sends the whole conversation again: about ${tokens(cost.tokens, region())} more tokens.`,
    ...(cost.compacts ? ['It is too long for this model, so it is compacted first.'] : []),
  ].join(' ')
  const answer = await prompt.chooseTicking('chat', {
    title: `Switch to ${name}?`,
    detail,
    options: [
      { id: 'switch', label: 'Switch', primary: true },
      { id: 'cancel', label: 'Cancel', lands: true },
    ],
    tick: "Don't ask again",
  })
  if (answer?.id !== 'switch') return false
  if (answer.ticked) keep(KEY, 'never')
  return true
}
