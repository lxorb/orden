import { conversationUrl, type Usage } from '../../../ai-providers/src/api'
import { wireEffort } from './effort'
import { learnt } from './learned'
import type { Call } from './transcript'
import { geminiUsage } from './usage'
import { type Answer, type Ending, endingOf, type Heard, PartsReader, record, saying, text, type Wire } from './wire'

type Piece = Record<string, unknown>
interface Content {
  role: 'user' | 'model'
  parts: Piece[]
}
export const UNSIGNED = 'skip_thought_signature_validator'
const MADE = 'gemini-call-'
const ENDINGS: Record<string, Ending> = {
  MAX_TOKENS: 'max_tokens',
  SAFETY: 'refusal',
  RECITATION: 'refusal',
  BLOCKLIST: 'refusal',
  PROHIBITED_CONTENT: 'refusal',
  SPII: 'refusal',
  IMAGE_SAFETY: 'refusal',
  LANGUAGE: 'refusal',
}
const words = (text: string): Piece[] => (text ? [{ text }] : [])
const picture = (one: { mime: string; data: string }): Piece => ({ inlineData: { mimeType: one.mime, data: one.data } })
const named = ({ id, name }: { id: string; name: string }) => ({ ...(id.startsWith(MADE) ? {} : { id }), name })
const contents = saying<Content>({
  user: ({ text, images }) => [{ role: 'user', parts: [...words(text), ...images.map(picture)] }],
  assistant: ({ text, calls }) => {
    const parts = calls.map((one, at) => ({
      functionCall: { ...named(one), args: typeof one.args === 'object' && one.args !== null ? one.args : {} },
      ...(at === 0 ? { thoughtSignature: UNSIGNED } : {}),
    }))
    return [{ role: 'model', parts: [...words(text), ...parts] }]
  },
  tool: (results) => {
    const parts = results.map((one) => ({
      functionResponse: {
        ...named(one),
        response: { [one.output.error ? 'error' : 'output']: one.output.text || ' ' },
      },
    }))
    return [{ role: 'user', parts: [...parts, ...results.flatMap((one) => one.output.images.map(picture))] }]
  },
})
const messages: Wire['messages'] = (steps) => contents(steps).filter((one) => one.parts.length)
export const gemini: Wire = {
  messages,
  request(ask) {
    const thinks = ask.model.thinking !== false && learnt(ask.provider.id, ask.model.id).reasons !== false
    const level = thinks ? wireEffort('gemini', ask.effort) : null
    const declared = ask.tools.map(({ name, description, inputSchema }) => ({
      name,
      description,
      parametersJsonSchema: inputSchema,
    }))
    const tools = [
      ...(declared.length ? [{ functionDeclarations: declared }] : []),
      ...(ask.web ? [{ googleSearch: {} }] : []),
    ]
    const body = {
      ...(ask.system ? { systemInstruction: { parts: [{ text: ask.system }] } } : {}),
      contents: messages(ask.steps),
      ...(tools.length ? { tools } : {}),
      generationConfig: {
        ...(ask.model.output ? { maxOutputTokens: ask.model.output } : {}),
        ...(thinks ? { thinkingConfig: { includeThoughts: true, ...(level ? { thinkingLevel: level } : {}) } } : {}),
      },
    }
    return { url: conversationUrl(ask.provider, ask.model.id), body, headers: {} }
  },
  reader: (window) => new GeminiReader(window),
}
class GeminiReader extends PartsReader {
  private readonly kept: Piece[] = []
  private readonly calls: Call[] = []
  private finish = ''
  private blocked = ''
  private usage: Usage | undefined
  private readonly made = crypto.randomUUID()
  heard(event: unknown): Heard {
    const said = record(event)
    if (said.error) return { trouble: said }
    if (said.usageMetadata) this.usage = geminiUsage(said.usageMetadata, this.window)
    this.blocked = text(record(said.promptFeedback).blockReason) || this.blocked
    const candidate = record(Array.isArray(said.candidates) ? said.candidates[0] : null)
    this.finish = text(candidate.finishReason) || this.finish
    const { parts } = record(candidate.content)
    const changed = Array.isArray(parts) ? parts.map(record).flatMap((piece) => this.took(piece)) : []
    return { changed, model: text(said.modelVersion), ...(this.usage ? { usage: this.usage } : {}) }
  }
  private took(piece: Piece): number[] {
    if (piece.functionCall) {
      const call = record(piece.functionCall)
      const id = text(call.id) || `${MADE}${this.made}-${String(this.calls.length)}`
      const [name, args] = [text(call.name), record(call.args)]
      this.calls.push({ id, name, args })
      this.kept.push({ ...piece })
      this.thinking = null
      return [this.add({ kind: 'tool', id, verb: name, args, state: 'running' })]
    }
    if (typeof piece.text !== 'string') {
      if (Object.keys(piece).length) this.kept.push({ ...piece })
      return []
    }
    const thought = piece.thought === true
    this.keep(piece.text, thought, text(piece.thoughtSignature))
    if (!piece.text) return []
    return [thought ? this.think(piece.text) : this.say(piece.text)]
  }
  private keep(words: string, thought: boolean, signature: string): void {
    const last = this.kept.at(-1)
    const open = last && !last.thoughtSignature ? last : null
    const same = typeof open?.text === 'string' && (open.thought === true) === thought
    const signed = signature ? { thoughtSignature: signature } : {}
    if (open && same) Object.assign(open, { text: `${text(open.text)}${words}` }, signed)
    else if (open && !words && signature) Object.assign(open, signed)
    else this.kept.push({ text: words, ...(thought ? { thought: true } : {}), ...signed })
  }
  protected override say(words: string): number {
    this.thinking = null
    return super.say(words)
  }
  finished(saidDone: boolean): boolean {
    return saidDone || this.finish !== '' || this.blocked !== ''
  }
  answer(): Answer {
    const parts = this.kept.filter((one) => typeof one.text !== 'string' || one.text || one.thoughtSignature)
    const ending = endingOf(this.blocked ? 'refusal' : ENDINGS[this.finish], this.calls)
    return {
      messages: parts.length ? [{ role: 'model', parts }] : [],
      calls: [...this.calls],
      ending,
      ...(ending === 'refusal' ? { refusal: this.blocked || this.finish } : {}),
    }
  }
}
