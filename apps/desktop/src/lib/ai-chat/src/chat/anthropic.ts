import { conversationUrl, type ToolOutput, type Usage } from '../../../ai-providers/src/api'
import { ANTHROPIC_COMPACT_BETA } from './catalogue'
import { wireEffort } from './effort'
import type { Call } from './transcript'
import { anthropicUsage } from './usage'
import {
  type Answer,
  argsOf,
  type Ending,
  endingOf,
  type Heard,
  PartsReader,
  record,
  saying,
  text,
  type Wire,
} from './wire'

export const PER_MESSAGE_BETA = 'mid-conversation-output-config-2026-07-01'
const FAST_BETA = 'fast-mode-2026-02-01'
const MOST_TOKENS = 32_000
const ENDINGS: Record<string, Ending> = {
  max_tokens: 'max_tokens',
  model_context_window_exceeded: 'max_tokens',
  refusal: 'refusal',
}
type Block = Record<string, unknown>
interface Message {
  role: string
  content: unknown
  output_config?: unknown
}
const picture = (one: { mime: string; data: string }): Block => ({
  type: 'image',
  source: { type: 'base64', media_type: one.mime, data: one.data },
})
const resultBlock = (id: string, { text, images, error }: ToolOutput): Block => ({
  type: 'tool_result',
  tool_use_id: id,
  ...(error ? { is_error: true } : {}),
  content: [{ type: 'text', text }, ...images.map(picture)],
})
const spoken = saying<Message>({
  user: ({ text, images }) => [{ role: 'user', content: [...images.map(picture), { type: 'text', text }] }],
  assistant: ({ text, calls }) => [
    {
      role: 'assistant',
      content: [
        { type: 'text', text },
        ...calls.map((one) => ({ type: 'tool_use', id: one.id, name: one.name, input: record(one.args) })),
      ],
    },
  ],
  tool: (results) => [{ role: 'user', content: results.map((one) => resultBlock(one.id, one.output)) }],
  compacted: (block) => [{ role: 'assistant', content: [block] }],
  effort(step) {
    const effort = wireEffort('anthropic', step)
    return effort ? [{ role: 'system', content: [], output_config: { effort } }] : []
  },
})
const isBlank = (block: unknown): boolean => record(block).type === 'text' && !text(record(block).text).trim()
function told(block: Block): Block {
  if (block.type !== 'tool_result' || !Array.isArray(block.content)) return block
  const content = block.content.map((one: unknown) => (isBlank(one) ? { type: 'text', text: '(no words)' } : one))
  return { ...block, content }
}
const withWords = (messages: readonly Message[]): Message[] =>
  messages
    .map((one) =>
      Array.isArray(one.content)
        ? { ...one, content: one.content.filter((block) => !isBlank(block)).map((block) => told(record(block))) }
        : one,
    )
    .filter((one) => !Array.isArray(one.content) || one.content.length || one.role === 'system')
const carriesCompaction = (messages: readonly Message[]): boolean =>
  messages.some((one) => Array.isArray(one.content) && one.content.some((block) => record(block).type === 'compaction'))
export const anthropic: Wire = {
  messages: (steps) => withWords(spoken(steps)),
  request(ask) {
    const messages = withWords(spoken(ask.steps))
    const fast = ask.fast && ask.model.fast
    const betas = [
      ...(carriesCompaction(messages) ? [ANTHROPIC_COMPACT_BETA] : []),
      ...(messages.some((one) => one.role === 'system') ? [PER_MESSAGE_BETA] : []),
      ...(fast ? [FAST_BETA] : []),
    ]
    const effort = wireEffort('anthropic', ask.perMessage && ask.base ? ask.base : ask.effort)
    const tools = [
      ...ask.tools.map(({ name, description, inputSchema }) => ({ name, description, input_schema: inputSchema })),
      ...(ask.web ? [{ type: 'web_search_20260209', name: 'web_search' }] : []),
    ]
    const body = {
      model: ask.model.id,
      max_tokens: Math.min(MOST_TOKENS, ask.model.output ?? MOST_TOKENS),
      stream: true,
      cache_control: { type: 'ephemeral' },
      ...(ask.system ? { system: ask.system } : {}),
      messages,
      ...(tools.length ? { tools } : {}),
      ...(ask.model.thinking ? { thinking: { type: 'adaptive', display: 'summarized' } } : {}),
      ...(effort ? { output_config: { effort } } : {}),
      ...(fast ? { speed: 'fast' } : {}),
    }
    return {
      url: conversationUrl(ask.provider),
      body,
      headers: betas.length ? { 'anthropic-beta': betas.join(',') } : {},
    }
  },
  reader: (window) => new AnthropicReader(window),
}
interface Open {
  block: Block
  part: number | null
  json: string
  started: number
}
const isCall = ({ type }: Block): boolean => type === 'tool_use' || type === 'server_tool_use'
class AnthropicReader extends PartsReader {
  private readonly blocks: Block[] = []
  private readonly open = new Map<number, Open>()
  private counted: Record<string, unknown> = {}
  private stop = ''
  private over = false
  private category = ''
  heard(event: unknown): Heard {
    const said = record(event)
    switch (said.type) {
      case 'message_start': {
        const message = record(said.message)
        return { model: text(message.model), usage: this.count(message.usage) }
      }
      case 'message_stop':
        this.over = true
        return {}
      case 'content_block_start':
        return this.started(Number(said.index), record(said.content_block))
      case 'content_block_delta':
        return this.grew(Number(said.index), record(said.delta))
      case 'content_block_stop':
        return this.stopped(Number(said.index))
      case 'message_delta': {
        const delta = record(said.delta)
        this.stop = text(delta.stop_reason) || this.stop
        this.category = text(record(delta.stop_details).category) || this.category
        return { usage: this.count(said.usage) }
      }
      case 'error':
        return { trouble: said }
      default:
        return {}
    }
  }
  private count(usage: unknown): Usage {
    const given = Object.entries(record(usage)).filter(([, value]) => value != null)
    this.counted = { ...this.counted, ...Object.fromEntries(given) }
    return anthropicUsage(this.counted, this.window)
  }
  private started(index: number, block: Block): Heard {
    const open: Open = { block: { ...block }, part: null, json: '', started: Date.now() }
    this.open.set(index, open)
    if (block.type === 'text') open.part = this.add({ kind: 'text', text: text(block.text) })
    else if (block.type === 'thinking') open.part = this.add({ kind: 'thinking', text: text(block.thinking), ms: 0 })
    else if (isCall(block)) {
      const [id, verb] = [text(block.id), text(block.name)]
      open.part = this.add({ kind: 'tool', id, verb, args: {}, state: 'running' })
    }
    return open.part === null ? {} : { changed: [open.part] }
  }
  private grew(index: number, delta: Block): Heard {
    const open = this.open.get(index)
    if (!open) return {}
    const { block } = open
    switch (delta.type) {
      case 'text_delta':
      case 'thinking_delta': {
        const kind = delta.type === 'text_delta' ? 'text' : 'thinking'
        block[kind] = text(block[kind]) + text(delta[kind])
        const part = this.parts[open.part ?? -1]
        if (open.part === null || part?.kind !== kind) return {}
        part.text = text(block[kind])
        return { changed: [open.part] }
      }
      case 'signature_delta':
        block.signature = text(delta.signature)
        return {}
      case 'input_json_delta':
        open.json += text(delta.partial_json)
        return {}
      case 'citations_delta':
        block.citations = [...(Array.isArray(block.citations) ? (block.citations as unknown[]) : []), delta.citation]
        return {}
      case 'compaction_delta':
        block.content = text(delta.content)
        return {}
      default:
        return {}
    }
  }
  private stopped(index: number): Heard {
    const open = this.open.get(index)
    if (!open) return {}
    this.open.delete(index)
    const { block } = open
    if (isCall(block)) block.input = argsOf(open.json)
    this.blocks.push(block)
    if (open.part === null) return {}
    const part = this.parts[open.part]
    if (part?.kind === 'thinking') part.ms = Date.now() - open.started
    if (part?.kind === 'tool') {
      part.args = block.input
      if (block.type === 'server_tool_use') part.state = 'ok'
    }
    return { changed: [open.part] }
  }
  finished(saidDone: boolean): boolean {
    return saidDone || this.over || this.stop !== ''
  }
  answer(): Answer {
    for (const { block } of this.open.values()) if (!isCall(block)) this.blocks.push(block)
    this.open.clear()
    const calls: Call[] = this.blocks
      .filter((one) => one.type === 'tool_use')
      .map((one) => ({ id: text(one.id), name: text(one.name), args: one.input ?? {} }))
    const content = this.blocks.map((one) => ('input' in one ? { ...one, input: record(one.input) } : one))
    const paused = this.stop === 'pause_turn' && !calls.length ? 'pause' : undefined
    return {
      messages: content.length ? [{ role: 'assistant', content }] : [],
      calls,
      ending: endingOf(ENDINGS[this.stop] ?? paused, calls),
      ...(this.category ? { refusal: this.category } : {}),
    }
  }
}
