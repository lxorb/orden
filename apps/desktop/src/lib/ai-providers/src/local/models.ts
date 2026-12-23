import type { ModelInfo } from '../chat/types'
import type { LocalKind } from '../providers'
import { effortsOf, list, record, text } from '../read'

const GEMINI_CLI_MODELS: ModelInfo[] = [
  ['auto', 'Auto'],
  ['pro', 'Pro'],
  ['flash', 'Flash'],
  ['flash-lite', 'Flash-Lite'],
].map(([id = '', name = '']) => ({
  id,
  name,
  window: null,
  efforts: ['auto'],
  images: false,
  fast: false,
}))
function claudeWindow(...names: unknown[]): number | null {
  return names.some((name) => text(name).endsWith('[1m]')) ? 1_000_000 : null
}
export function modelsIn(kind: LocalKind, listed: unknown): ModelInfo[] {
  if (kind === 'gemini-cli') return GEMINI_CLI_MODELS
  if (kind === 'claude-code') {
    return list(record(listed).models)
      .map(record)
      .filter((one) => text(one.value))
      .map((one) => ({
        id: text(one.value),
        name: text(one.displayName) || text(one.value),
        window: claudeWindow(one.value, one.resolvedModel),
        efforts: effortsOf(list(one.supportedEffortLevels)),
        images: true,
        fast: false,
      }))
  }
  return list(record(listed).data)
    .map(record)
    .filter((one) => one.hidden !== true && typeof (one.model ?? one.id) === 'string')
    .map((one) => {
      const id = String(one.model ?? one.id)
      return {
        id,
        name: text(one.displayName) || id,
        window: null,
        efforts: effortsOf(list(one.supportedReasoningEfforts).map((row) => record(row).reasoningEffort)),
        images: list(one.inputModalities).includes('image'),
        fast: list(one.serviceTiers).some((tier) => record(tier).id === 'priority'),
      }
    })
}
