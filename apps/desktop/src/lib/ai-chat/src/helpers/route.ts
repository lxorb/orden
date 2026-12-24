import { sought } from '@orden/markdown/sought'
import { isLocal, type ModelInfo, type Provider } from '../../../ai-providers/src/api'

export interface Offered {
  provider: Provider
  models: readonly ModelInfo[]
}
export type Routed = { provider: Provider; model: string } | { refused: string }
const NAMED = 24
function parentFirst(offered: readonly Offered[], parent: Provider | null): Offered[] {
  if (!parent) return [...offered]
  const mine = offered.filter((one) => one.provider.id === parent.id)
  return [...mine, ...offered.filter((one) => one.provider.id !== parent.id)]
}
export function routed(want: string, offered: readonly Offered[], parent: Provider | null): Routed {
  const asked = sought(want.trim())
  const order = parentFirst(offered, parent)
  if (!asked) {
    const provider = parent ?? order[0]?.provider
    if (!provider) return { refused: 'there is no AI provider set up' }
    return { provider, model: isLocal(provider.kind) ? '' : provider.model }
  }
  const is = (one: ModelInfo) => sought(one.id) === asked || sought(one.name) === asked
  const holds = (one: ModelInfo) => sought(one.id).includes(asked) || sought(one.name).includes(asked)
  for (const test of [is, holds]) {
    for (const { provider, models } of order) {
      const found = models.find(test)
      if (found) return { provider, model: found.id }
    }
  }
  const names = order.flatMap(({ models }) => models.map((one) => one.id)).slice(0, NAMED)
  return {
    refused: names.length
      ? `no model called "${want}" is offered. Models: ${names.join(', ')}`
      : `no model called "${want}" is offered`,
  }
}
