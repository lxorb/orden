import type { Api, Usage } from './types'
import { record } from '../read'

function count(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0
}
const USAGE: Record<Api, (usage: Record<string, unknown>, window: number | null) => Usage> = {
  anthropic(usage, window) {
    const read = count(usage.cache_read_input_tokens)
    const input = count(usage.input_tokens) + read + count(usage.cache_creation_input_tokens)
    return { input, cached: read, output: count(usage.output_tokens), reasoning: 0, window }
  },
  responses(usage, window) {
    return {
      input: count(usage.input_tokens),
      cached: count(record(usage.input_tokens_details).cached_tokens),
      output: count(usage.output_tokens),
      reasoning: count(record(usage.output_tokens_details).reasoning_tokens),
      window,
    }
  },
  gemini(usage, window) {
    const thoughts = count(usage.thoughtsTokenCount)
    return {
      input: count(usage.promptTokenCount) + count(usage.toolUsePromptTokenCount),
      cached: count(usage.cachedContentTokenCount),
      output: count(usage.candidatesTokenCount) + thoughts,
      reasoning: thoughts,
      window,
    }
  },
  completions(usage, window) {
    const cost = usage.cost
    return {
      input: count(usage.prompt_tokens),
      cached: count(record(usage.prompt_tokens_details).cached_tokens),
      output: count(usage.completion_tokens),
      reasoning: count(record(usage.completion_tokens_details).reasoning_tokens),
      window,
      ...(typeof cost === 'number' && Number.isFinite(cost) ? { cost } : {}),
    }
  },
}
export const usageIn = (api: Api, said: unknown, window: number | null = null): Usage =>
  USAGE[api](record(said), window)
