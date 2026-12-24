import { conversationUrl, jsonOf, type Usage } from '../../../ai-providers/src/api'
import { wireEffort } from './effort'
import { learnt } from './learned'
import { outputText, type Call } from './transcript'
import { completionsUsage } from './usage'
import {
  type Answer,
  argsOf,
  dataUrl,
  type Ending,
  endingOf,
  type Heard,
  PartsReader,
  record,
  saying,
  text,
  type Wire,
} from './wire'

type Message = Record<string, unknown>
const ENDINGS: Record<string, Ending> = { length: 'max_tokens', content_filter: 'refusal' }
const toolCall = (one: Call) => ({
  id: one.id,
  type: 'function',
  function: { name: one.name, arguments: jsonOf(record(one.args)) },
})
const assistant = (words: string, calls: readonly Call[]): Message => ({
  role: 'assistant',
  content: words || null,
  ...(calls.length ? { tool_calls: calls.map(toolCall) } : {}),
})
const messages = saying<Message>({
  user: ({ text, images }) => {
    if (!images.length) return [{ role: 'user', content: text }]
    const pictures = images.map((one) => ({ type: 'image_url', image_url: { url: dataUrl(one) } }))
    return [{ role: 'user', content: [...(text ? [{ type: 'text', text }] : []), ...pictures] }]
  },
  assistant: ({ text, calls }) => [assistant(text, calls)],
  tool: (results) => results.map((one) => ({ role: 'tool', tool_call_id: one.id, content: outputText(one.output) })),
})
export const completions: Wire = {
  messages,
  request(ask) {
    const known = learnt(ask.provider.id, ask.model.id)
    const effort = known.reasons === false ? null : wireEffort('completions', ask.effort)
    const tools = known.tools === false ? [] : ask.tools
    const body = {
      model: ask.model.id,
      messages: [...(ask.system ? [{ role: 'system', content: ask.system }] : []), ...messages(ask.steps)],
      stream: true,
      stream_options: { include_usage: true },
      ...(tools.length
        ? {
            tools: tools.map(({ name, description, inputSchema }) => ({
              type: 'function',
              function: { name, description, parameters: inputSchema },
            })),
          }
        : {}),
      ...(effort ? { reasoning_effort: effort } : {}),
    }
    return { url: conversationUrl(ask.provider), body, headers: {} }
  },
  reader: (window) => new CompletionsReader(window),
}
interface Arriving {
  index: number
  id: string
  name: string
  json: string
  part: number
}
class CompletionsReader extends PartsReader {
  private readonly calls: Arriving[] = []
  private readonly made = crypto.randomUUID()
  private words = ''
  private finish = ''
  private usage: Usage | undefined
  heard(event: unknown): Heard {
    const said = record(event)
    if (said.error) return { trouble: said }
    const changed: number[] = []
    const model = text(said.model)
    if (said.usage) this.usage = completionsUsage(said.usage, this.window)
    const choice = record(Array.isArray(said.choices) ? said.choices[0] : null)
    const delta = record(choice.delta)
    this.finish = text(choice.finish_reason) || this.finish
    const thought = text(delta.reasoning_content) || text(delta.reasoning)
    if (thought) changed.push(this.think(thought))
    const words = text(delta.content) || text(delta.refusal)
    if (words) changed.push(this.say(words))
    if (Array.isArray(delta.tool_calls)) {
      for (const piece of delta.tool_calls.map(record)) changed.push(this.call(piece))
    }
    return { changed, model, ...(this.usage ? { usage: this.usage } : {}) }
  }
  protected override say(words: string): number {
    this.words += words
    return super.say(words)
  }
  private call(piece: Record<string, unknown>): number {
    const index = Number(piece.index ?? 0)
    const fn = record(piece.function)
    const id = text(piece.id)
    let arriving = this.calls.filter((one) => one.index === index).at(-1)
    if (!arriving || (id && arriving.id && id !== arriving.id && text(fn.name))) {
      const part = this.add({ kind: 'tool', id: '', verb: '', args: {}, state: 'running' })
      arriving = { index, id: '', name: '', json: '', part }
      this.calls.push(arriving)
    }
    arriving.id ||= id
    arriving.name += text(fn.name)
    arriving.json += text(fn.arguments)
    const part = this.parts[arriving.part]
    if (part?.kind === 'tool') Object.assign(part, { id: arriving.id, verb: arriving.name })
    return arriving.part
  }
  finished(saidDone: boolean): boolean {
    return saidDone || this.finish !== ''
  }
  answer(): Answer {
    const calls: Call[] = this.calls.map((one, at) => ({
      id: one.id || `call_${this.made}_${String(at)}`,
      name: one.name,
      args: argsOf(one.json),
    }))
    for (const [at, { id, args }] of calls.entries()) {
      const part = this.parts[this.calls[at]?.part ?? -1]
      if (part?.kind === 'tool') Object.assign(part, { id, args })
    }
    return {
      messages: this.words || calls.length ? [assistant(this.words, calls)] : [],
      calls,
      ending: endingOf(ENDINGS[this.finish], calls),
    }
  }
}
