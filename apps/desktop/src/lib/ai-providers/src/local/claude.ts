import { isRecord } from '../../../platform/src/api'
import type { ModelInfo } from '../chat/types'
import { effortsOf, list, number, record, text, textIn } from '../read'
import { type Counted, eventIn, type Heard, type Limit, type SignIn, troubled } from './heard'

const OWN = /^mcp__orden__/
const BEFORE_SUMMARY = /^This session is being continued[^]*?\nSummary:\n/
const AFTER_SUMMARY =
  /\n+(?:Continue the conversation from where|If you need specific details from before|The messages after this summary)[^]*$/
export function claudeReader(): (line: string) => Heard {
  let streamed = false
  let summing = false
  let counted: Counted = {}
  return (line) => {
    const event = eventIn(line)
    const { content } = record(event.message)
    const blockOf = (type: string) =>
      list(content)
        .map(record)
        .find((one) => one.type === type)
    if (event.parent_tool_use_id) {
      const id = text(record(blockOf('tool_use')).id)
      return id ? { helper: { id, step: text(event.parent_tool_use_id) } } : {}
    }
    switch (event.type) {
      case 'system':
        if (event.subtype === 'compact_boundary') summing = true
        if (event.subtype === 'status' && event.status !== 'requesting')
          return { compacting: event.status === 'compacting' }
        return event.subtype === 'init' ? named(event.model) : {}
      case 'stream_event':
        return streamEvent(record(event.event))
      case 'assistant': {
        const tool = blockOf('tool_use')
        if (tool) return { tool: { id: text(tool.id), name: text(tool.name).replace(OWN, ''), args: tool.input ?? {} } }
        const words = streamed ? '' : textIn(content)
        return words ? { text: words } : {}
      }
      case 'user': {
        if (summing && event.isSynthetic === true) {
          summing = false
          return { compacted: textIn(content).replace(BEFORE_SUMMARY, '').replace(AFTER_SUMMARY, '') }
        }
        const tool = blockOf('tool_result')
        if (!tool) return {}
        const words = text(tool.content) || textIn(tool.content)
        return { tool: { id: text(tool.tool_use_id), name: '', done: { text: words, error: tool.is_error === true } } }
      }
      case 'rate_limit_event':
        return isRecord(event.rate_limit_info) ? { limit: limitIn(event.rate_limit_info) } : {}
      case 'result':
        return result(event)
      default:
        return {}
    }
  }
  function streamEvent(inner: Record<string, unknown>): Heard {
    const delta = record(inner.delta)
    switch (inner.type) {
      case 'message_start': {
        streamed = false
        const { usage, model } = record(inner.message)
        counted = isRecord(usage) ? countsIn(usage) : {}
        const { input = 0, cached = 0, output = 0 } = counted
        return { ...named(model), ...(input ? { usage: counted, spent: { input, cached, output } } : {}) }
      }
      case 'message_delta': {
        const output = record(inner.usage).output_tokens
        if (typeof output !== 'number') return {}
        const spent = { input: 0, cached: 0, output: output - (counted.output ?? 0) }
        counted = { ...counted, output }
        return { usage: counted, spent }
      }
      case 'content_block_delta':
        if (delta.type === 'thinking_delta' && text(delta.thinking)) return { thinking: text(delta.thinking) }
        if (delta.type !== 'text_delta' || !text(delta.text)) return {}
        streamed = true
        return { text: text(delta.text) }
      default:
        return {}
    }
  }
  function result(event: Record<string, unknown>): Heard {
    const windows = Object.values(record(event.modelUsage)).map((one) => number(record(one).contextWindow))
    const window = windows.find((one) => one > 0)
    const usage = window ? { usage: { ...counted, window } } : {}
    if (event.is_error !== true) return { ...usage, ended: 'end' }
    return { ...usage, ended: 'error', ...troubled(text(event.result) || text(event.subtype) || 'error') }
  }
}
function named(model: unknown): Heard {
  return text(model) ? { model: text(model).replace(/\[[^\]]*\]$/, '') } : {}
}
function countsIn(usage: Record<string, unknown>): Counted {
  const cached = number(usage.cache_read_input_tokens)
  const input = number(usage.input_tokens) + cached + number(usage.cache_creation_input_tokens)
  return { input, cached, output: number(usage.output_tokens) }
}
function limitIn({ status, resetsAt }: Record<string, unknown>): Limit {
  const state = status === 'rejected' ? 'reached' : status === 'allowed_warning' ? 'near' : 'fine'
  return { state, until: number(resetsAt) * 1000 || null, untilWords: null }
}
export function claudeStanding(out: string, _: string, fine: boolean): SignIn {
  const status = eventIn(out)
  if (status.loggedIn !== true) return { state: fine && !Object.keys(status).length ? 'unknown' : 'out' }
  const [plan, method] = [text(status.subscriptionType), text(status.authMethod)]
  const keyed = method && method !== 'claude.ai' ? 'API key' : null
  return {
    state: 'in',
    plan: plan ? plan.charAt(0).toUpperCase() + plan.slice(1) : keyed,
    account: text(status.email) || null,
  }
}
export function claudeModels(listed: unknown): ModelInfo[] {
  return list(record(listed).models)
    .map(record)
    .filter((one) => text(one.value))
    .map((one) => ({
      id: text(one.value),
      name: text(one.displayName) || text(one.value),
      window: [one.value, one.resolvedModel].some((name) => text(name).endsWith('[1m]')) ? 1_000_000 : null,
      efforts: effortsOf(list(one.supportedEffortLevels)),
      images: true,
      fast: false,
    }))
}
