import { isRecord } from '../../../platform/src/api'
import type { ModelInfo } from '../chat/types'
import { effortsOf, list, number, record, text, textIn } from '../read'
import { eventIn, type Heard, type Limit, type SignIn, troubled } from './heard'

const OWN = 'orden'
const NEAR = 80
export function codexReader(): (line: string) => Heard {
  const said = new Map<string, number>()
  let total = 0
  function more(id: string, text: string, whole: boolean): Heard {
    const before = said.get(id) ?? 0
    const gap = said.size > 0 && !said.has(id) ? '\n\n' : ''
    const next = whole ? text.slice(before) : text
    said.set(id, whole ? text.length : before + text.length)
    return next ? { text: gap + next } : {}
  }
  return (line) => {
    const event = eventIn(line)
    const params = record(event.params)
    switch (event.method) {
      case 'item/agentMessage/delta':
        return more(text(params.itemId), text(params.delta), false)
      case 'item/reasoning/summaryTextDelta':
      case 'item/reasoning/textDelta':
        return text(params.delta) ? { thinking: text(params.delta) } : {}
      case 'item/started':
      case 'item/completed': {
        const item = record(params.item)
        const done = event.method === 'item/completed'
        if (item.type === 'mcpToolCall') return toolIn(item, done)
        if (item.type === 'agentMessage' && done) return more(text(item.id), text(item.text), true)
        return item.type === 'contextCompaction' && done ? { compacted: true } : {}
      }
      case 'thread/compacted':
        return { compacted: true }
      case 'thread/tokenUsage/updated': {
        const said = record(params.tokenUsage)
        const usage = countsIn(record(said.last), number(said.modelContextWindow))
        const now = number(record(said.total).totalTokens)
        if (now && now === total) return { usage }
        total = now
        return { usage, spent: { input: usage.input, output: usage.output } }
      }
      case 'account/rateLimits/updated': {
        const limit = limitIn(record(params.rateLimits))
        return limit ? { limit } : {}
      }
      case 'error':
        return params.willRetry === true ? {} : trouble(record(params.error))
      case 'turn/completed': {
        const turn = record(params.turn)
        if (turn.status === 'completed') return { ended: 'end' }
        return turn.status === 'interrupted' ? { ended: 'stopped' } : { ended: 'error', ...trouble(record(turn.error)) }
      }
      default:
        return {}
    }
  }
}
function toolIn(item: Record<string, unknown>, done: boolean): Heard {
  if (item.server !== OWN) return {}
  const tool = { id: text(item.id), name: text(item.tool), args: item.arguments ?? {} }
  if (!done) return { tool }
  const { content } = record(item.result)
  const words = Array.isArray(content) ? textIn(content, '\n') : text(record(item.error).message)
  return { tool: { ...tool, done: { text: words, error: item.status === 'failed' || isRecord(item.error) } } }
}
function countsIn(last: Record<string, unknown>, window: number) {
  return {
    input: number(last.inputTokens),
    cached: number(last.cachedInputTokens),
    output: number(last.outputTokens),
    reasoning: number(last.reasoningOutputTokens),
    ...(window > 0 ? { window } : {}),
  }
}
function limitIn({ primary, secondary, rateLimitReachedType: reached }: Record<string, unknown>): Limit | null {
  const windows = [primary, secondary].map(record).filter((one) => typeof one.usedPercent === 'number')
  const fullest = windows.sort((a, b) => number(b.usedPercent) - number(a.usedPercent))[0]
  if (!fullest && !reached) return null
  const used = number(fullest?.usedPercent)
  const state = reached || used >= 100 ? 'reached' : used >= NEAR ? 'near' : 'fine'
  return { state, until: number(fullest?.resetsAt) * 1000 || null, untilWords: null }
}
function trouble({ message, codexErrorInfo: info }: Record<string, unknown>): Heard {
  const words = text(message)
  if (!words) return {}
  const again = /try again (?:at|in) ([^.]+?)\.?$/i.exec(words.trim())?.[1]?.trim() ?? null
  return troubled(words, info === 'unauthorized', info === 'usageLimitExceeded', again)
}
export function codexStanding(out: string, err: string, fine: boolean): SignIn {
  const words = `${out}\n${err}`
  if (/not logged in/i.test(words)) return { state: 'out' }
  if (/logged in using chatgpt/i.test(words)) return { state: 'in', plan: 'ChatGPT' }
  if (/logged in using an api key/i.test(words)) return { state: 'in', plan: 'API key' }
  return { state: fine ? 'in' : 'out' }
}
export function codexModels(listed: unknown): ModelInfo[] {
  return list(record(listed).data)
    .map(record)
    .filter((one) => one.hidden !== true && text(one.model ?? one.id))
    .map((one) => ({
      id: text(one.model ?? one.id),
      name: text(one.displayName) || text(one.model ?? one.id),
      window: null,
      efforts: effortsOf(list(one.supportedReasoningEfforts).map((row) => record(row).reasoningEffort)),
      images: list(one.inputModalities).includes('image'),
      fast: list(one.serviceTiers).some((tier) => record(tier).id === 'priority'),
    }))
}
