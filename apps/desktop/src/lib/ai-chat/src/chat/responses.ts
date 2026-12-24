import { conversationUrl, jsonOf, type Part } from '../../../ai-providers/src/api'
import { wireEffort } from './effort'
import { learnt } from './learned'
import { type Call, textOf } from './transcript'
import { responsesUsage } from './usage'
import {
  type Answer,
  argsOf,
  bareName,
  dataUrl,
  type Ending,
  endingOf,
  type Heard,
  PartsReader,
  record,
  saying,
  text,
  type ToolDef,
  type Wire,
} from './wire'

const NAMESPACE = 'orden'
const ENDINGS: Record<string, Ending> = { max_output_tokens: 'max_tokens', content_filter: 'refusal' }
type Item = Record<string, unknown>
const input = (text: string, images: readonly { mime: string; data: string }[]): Item[] => [
  ...(text ? [{ type: 'input_text', text }] : []),
  ...images.map((one) => ({ type: 'input_image', image_url: dataUrl(one) })),
]
const spoken = (text: string): Item[] => (text ? [{ role: 'assistant', content: [{ type: 'output_text', text }] }] : [])
const messages = saying<unknown>({
  user: ({ text, images }) => [{ role: 'user', content: input(text, images) }],
  assistant: ({ text, calls }) => [
    ...spoken(text),
    ...calls.map((one) => ({
      type: 'function_call',
      call_id: one.id,
      name: one.name,
      arguments: jsonOf(record(one.args)),
    })),
  ],
  tool: (results) =>
    results.map(({ id, output }) => {
      const words = output.text || ' '
      const said = output.images.length ? input(words, output.images) : words
      return { type: 'function_call_output', call_id: id, output: said }
    }),
  compacted: (block) => (Array.isArray(block) ? (block as unknown[]) : [block]),
})
function toolsOf(tools: readonly ToolDef[], plan: boolean, web: boolean): unknown[] {
  const functions = tools.map(({ name, description, inputSchema }) => ({
    type: 'function',
    name,
    description,
    parameters: inputSchema,
    strict: false,
  }))
  const description = 'The reader’s Orden: notes, tabs and pages.'
  const spaced = plan && functions.length
  return [
    ...(spaced ? [{ type: 'namespace', name: NAMESPACE, description, tools: functions }] : functions),
    ...(web ? [{ type: 'web_search' }] : []),
  ]
}
export const responses: Wire = {
  messages,
  request(ask) {
    const plan = ask.provider.kind === 'chatgpt'
    const effort = wireEffort('responses', ask.effort)
    const reasons = learnt(ask.provider.id, ask.model.id).reasons !== false
    const tools = toolsOf(ask.tools, plan, ask.web)
    const body = {
      model: ask.model.id,
      ...(ask.system ? { instructions: ask.system } : {}),
      input: messages(ask.steps),
      ...(tools.length ? { tools } : {}),
      ...(reasons
        ? {
            reasoning: { ...(effort ? { effort } : {}), summary: 'auto' },
            include: ['reasoning.encrypted_content'],
          }
        : {}),
      ...(ask.fast && ask.model.fast && !plan ? { service_tier: 'priority' } : {}),
      store: false,
      stream: true,
    }
    return { url: conversationUrl(ask.provider), body, headers: {} }
  },
  reader: (window) => new ResponsesReader(window),
}
class ResponsesReader extends PartsReader {
  private readonly drawn = new Map<number, number>()
  private readonly started = new Map<number, number>()
  private readonly items = new Map<number, Item>()
  private incomplete = ''
  private over = false
  heard(event: unknown): Heard {
    const said = record(event)
    const index = Number(said.output_index)
    const response = record(said.response)
    switch (said.type) {
      case 'response.created':
        return { model: text(response.model) }
      case 'response.output_item.added':
        return this.added(index, record(said.item))
      case 'response.output_text.delta':
      case 'response.refusal.delta':
        return this.grew(index, 'text', text(said.delta))
      case 'response.reasoning_summary_text.delta':
        return this.grew(index, 'thinking', text(said.delta))
      case 'response.reasoning_summary_part.added':
        return this.grew(index, 'thinking', this.drawn.has(index) ? '\n\n' : '')
      case 'response.output_item.done':
        return this.done(index, record(said.item))
      case 'response.completed':
      case 'response.done':
      case 'response.incomplete': {
        this.over = true
        this.incomplete = text(record(response.incomplete_details).reason)
        const output = Array.isArray(response.output) ? response.output : []
        output.forEach((one, at) => {
          if (!this.items.has(at)) this.items.set(at, record(one))
        })
        return { usage: responsesUsage(response.usage, this.window), model: text(response.model) }
      }
      case 'response.failed':
      case 'error': {
        const { usage } = response
        return { trouble: said, ...(usage ? { usage: responsesUsage(usage, this.window) } : {}) }
      }
      default:
        return {}
    }
  }
  private added(index: number, item: Item): Heard {
    this.started.set(index, Date.now())
    if (item.type === 'function_call') return this.called(index, text(item.call_id), bareName(text(item.name)))
    return item.type === 'web_search_call' ? this.called(index, text(item.id), 'web_search') : {}
  }
  private called(index: number, id: string, verb: string): Heard {
    return this.draw(index, { kind: 'tool', id, verb, args: {}, state: 'running' })
  }
  private draw(index: number, part: Part): Heard {
    const at = this.add(part)
    this.drawn.set(index, at)
    return { changed: [at] }
  }
  private grew(index: number, kind: 'text' | 'thinking', words: string): Heard {
    const at = this.drawn.get(index)
    if (at === undefined) {
      if (!words) return {}
      return this.draw(index, kind === 'text' ? { kind, text: words } : { kind, text: words, ms: 0 })
    }
    const part = this.parts[at]
    if (part?.kind === 'text' || part?.kind === 'thinking') part.text += words
    return { changed: [at] }
  }
  private done(index: number, item: Item): Heard {
    this.items.set(index, item)
    const at = this.drawn.get(index)
    if (at === undefined) return {}
    const part = this.parts[at]
    if (part?.kind === 'thinking') part.ms = Date.now() - (this.started.get(index) ?? Date.now())
    if (part?.kind === 'tool') {
      if (item.type === 'function_call') part.args = argsOf(text(item.arguments))
      else Object.assign(part, { args: record(item.action), state: 'ok' })
    }
    return { changed: [at] }
  }
  finished(saidDone: boolean): boolean {
    return saidDone || this.over
  }
  answer(): Answer {
    const items = [...this.items.entries()].sort(([a], [b]) => a - b).map(([, one]) => sentBack(one))
    const calls: Call[] = items
      .filter((one) => one.type === 'function_call')
      .map((one) => ({
        id: text(one.call_id),
        name: bareName(text(one.name)),
        args: argsOf(text(one.arguments)),
      }))
    const said = items.some((one) => one.type === 'message') ? [] : spoken(textOf(this.parts))
    return { messages: [...items, ...said], calls, ending: endingOf(ENDINGS[this.incomplete], calls) }
  }
}
function sentBack(item: Item): Item {
  const kept = { ...item }
  delete kept.id
  delete kept.status
  return kept
}
