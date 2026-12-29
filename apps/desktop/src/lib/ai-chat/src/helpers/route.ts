import { sought } from '@orden/markdown/words'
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
export function modelNamed(name: string, lists: readonly (readonly ModelInfo[])[]) {
  const want = sought(name.trim())
  const all = lists.flatMap((models, at) => models.map((model) => ({ at, model })))
  const said = ({ model }: (typeof all)[number]) => [sought(model.id), sought(model.name)]
  return all.find((one) => said(one).includes(want)) ?? all.find((one) => said(one).some((word) => word.includes(want)))
}
export function routed(want: string, offered: readonly Offered[], parent: Provider | null): Routed {
  const order = parentFirst(offered, parent)
  if (!want.trim()) {
    const provider = parent ?? order[0]?.provider
    if (!provider) return { refused: 'there is no AI provider set up' }
    return { provider, model: isLocal(provider.kind) ? '' : provider.model }
  }
  const lists = order.map((one) => one.models)
  const found = modelNamed(want, lists)
  const provider = found && order[found.at]?.provider
  if (provider) return { provider, model: found.model.id }
  const names = order.flatMap(({ models }) => models.map((one) => one.id)).slice(0, NAMED)
  return {
    refused: names.length
      ? `no model called "${want}" is offered. Models: ${names.join(', ')}`
      : `no model called "${want}" is offered`,
  }
}
