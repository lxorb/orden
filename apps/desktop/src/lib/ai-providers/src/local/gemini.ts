import type { ModelInfo } from '../chat/types'
import { number, record, text } from '../read'
import { eventIn, type Heard, type SignIn, troubled } from './heard'

const OWN = /^mcp_orden_/
const QUOTA = /quota|resource_exhausted|\b429\b/i
const trouble = (words: string): Heard => troubled(words, false, QUOTA.test(words))
export function geminiReader(): (line: string) => Heard {
  let streamed = false
  return (line) => {
    const event = eventIn(line)
    const id = text(event.tool_id)
    const failed = text(record(event.error).message)
    switch (event.type) {
      case 'init':
        streamed = false
        return text(event.model) ? { model: text(event.model) } : {}
      case 'message':
        if (event.role !== 'assistant' || !text(event.content) || (streamed && event.delta !== true)) return {}
        streamed ||= event.delta === true
        return { text: text(event.content) }
      case 'tool_use':
        return { tool: { id, name: text(event.tool_name).replace(OWN, ''), args: event.parameters ?? {} } }
      case 'tool_result': {
        const error = event.status === 'error'
        return { tool: { id, name: '', done: { text: (error && failed) || text(event.output), error } } }
      }
      case 'error':
        return event.severity === 'error' && text(event.message) ? trouble(text(event.message)) : {}
      case 'result': {
        const { input_tokens: input, output_tokens: output, cached } = record(event.stats)
        const usage = { input: number(input), cached: number(cached), output: number(output) }
        const spent = { input: usage.input, output: usage.output }
        const counted = usage.input || usage.output ? { usage, spent } : {}
        if (event.status !== 'error') return { ...counted, ended: 'end' }
        return { ...counted, ended: 'error', ...trouble(failed || 'error') }
      }
      default:
        return {}
    }
  }
}
const PLANS: Record<string, string> = { 'api-key': 'API key', vertex: 'Vertex AI' }
export function geminiStanding(out: string): SignIn {
  const status = eventIn(out)
  if (status.signedIn !== true) return { state: Object.keys(status).length ? 'out' : 'unknown' }
  return { state: 'in', plan: PLANS[text(status.method)] ?? null, account: text(status.email) || null }
}
export function geminiModels(): ModelInfo[] {
  const names = { auto: 'Auto', pro: 'Pro', flash: 'Flash', 'flash-lite': 'Flash-Lite' }
  const plain = { window: null, efforts: ['auto' as const], images: false, fast: false }
  return Object.entries(names).map(([id, name]) => ({ id, name, ...plain }))
}
