import { isRecord } from '../../../platform/src/api'
import { list, record, text } from '../read'
import { type Counted, eventIn, type Heard, type Limit, saysLimit, saysSignedOut, type ToolHeard } from './heard'

const OWN = /^mcp__orden__/
export function claudeReader(): (line: string) => Heard {
  let streamed = false
  let counted: Counted = {}
  return (line) => {
    const event = eventIn(line)
    if (!event || event.parent_tool_use_id) return {}
    switch (event.type) {
      case 'system':
        if (event.subtype === 'compact_boundary') return { compacted: true }
        return event.subtype === 'init' ? named(event.model) : {}
      case 'stream_event':
        return streamEvent(record(event.event))
      case 'assistant': {
        const blocks = list(record(event.message).content).map(record)
        const tool = toolUse(blocks)
        if (tool) return { tool }
        const words = streamed ? '' : textOf(blocks)
        return words ? { text: words } : {}
      }
      case 'user': {
        const tool = toolResult(list(record(event.message).content).map(record))
        return tool ? { tool } : {}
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
    if (inner.type === 'message_start') {
      streamed = false
      const { usage, model } = record(inner.message)
      counted = isRecord(usage) ? countsIn(usage) : {}
      return { ...named(model), ...(counted.input ? { usage: { ...counted } } : {}) }
    }
    if (inner.type === 'message_delta') {
      const output = record(inner.usage).output_tokens
      if (typeof output !== 'number') return {}
      counted = { ...counted, output }
      return { usage: { ...counted } }
    }
    const delta = record(inner.delta)
    if (inner.type !== 'content_block_delta') return {}
    const thinking = delta.type === 'thinking_delta' && text(delta.thinking)
    if (thinking) return { thinking }
    const words = delta.type === 'text_delta' && text(delta.text)
    if (!words) return {}
    streamed = true
    return { text: words }
  }
  function result(event: Record<string, unknown>): Heard {
    const window = windowIn(record(event.modelUsage))
    const usage: Heard = window ? { usage: { ...counted, window } } : {}
    if (event.is_error !== true) return { ...usage, ended: 'end' }
    const words = text(event.result) || (typeof event.subtype === 'string' ? event.subtype : 'error')
    return {
      ...usage,
      ended: 'error',
      trouble: words,
      ...(saysSignedOut(words) ? { signedOut: true } : {}),
      ...(saysLimit(words) ? { limit: { state: 'reached', until: null, untilWords: null } } : {}),
    }
  }
}
type Block = Record<string, unknown>
function named(model: unknown): Heard {
  if (typeof model !== 'string' || !model) return {}
  return { model: model.replace(/\[[^\]]*\]$/, '') }
}
const textOf = (blocks: readonly Block[]) => blocks.map((one) => (one.type === 'text' ? text(one.text) : '')).join('')
function toolUse(blocks: readonly Block[]): ToolHeard | null {
  for (const { type, id, name, input } of blocks)
    if (type === 'tool_use' && typeof id === 'string' && typeof name === 'string')
      return { id, name: name.replace(OWN, ''), args: input ?? {} }
  return null
}
function toolResult(blocks: readonly Block[]): ToolHeard | null {
  for (const { type, tool_use_id: id, content, is_error: error } of blocks)
    if (type === 'tool_result' && typeof id === 'string') {
      const words = text(content) || textOf(list(content).map(record))
      return { id, name: '', done: { text: words, error: error === true } }
    }
  return null
}
function countsIn(usage: Record<string, unknown>): Counted {
  const number = (key: string) => (typeof usage[key] === 'number' ? usage[key] : 0)
  const cached = number('cache_read_input_tokens')
  const input = number('input_tokens') + cached + number('cache_creation_input_tokens')
  return { input, cached, output: number('output_tokens') }
}
function windowIn(usage: Record<string, unknown>): number | null {
  for (const one of Object.values(usage)) {
    const window = record(one).contextWindow
    if (typeof window === 'number' && window > 0) return window
  }
  return null
}
function limitIn(info: Record<string, unknown>): Limit {
  const state = info.status === 'rejected' ? 'reached' : info.status === 'allowed_warning' ? 'near' : 'fine'
  const until = typeof info.resetsAt === 'number' ? info.resetsAt * 1000 : null
  return { state, until, untilWords: null }
}
