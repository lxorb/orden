import type { Part, Question, ToolOutput, Turn, Usage } from '../../ai-providers/src/api'
import type { AssistantInfo, Event, Info, Message, OcPart, PermissionRequest, Request, Session } from './types'

const ORDEN = 'orden_'
export const verbOf = (tool: string): string => (tool.startsWith(ORDEN) ? tool.slice(ORDEN.length) : tool)
const text = (value: unknown): string => (typeof value === 'string' ? value : '')
export function asksOf(request: PermissionRequest): string {
  const first = request.patterns[0] ?? ''
  if (request.permission === 'bash') return `Run ${text(request.metadata.command) || request.patterns.join(' ')}`
  if (request.permission === 'edit') return `Edit ${text(request.metadata.filepath) || first}`
  if (request.permission === 'webfetch') return `Open ${text(request.metadata.url) || first}`
  if (request.permission === 'external_directory') return `Reach outside the space: ${first}`
  const verb = verbOf(request.permission).replace(/_/g, ' ')
  return request.patterns.length && first !== '*' ? `${verb} ${request.patterns.join(', ')}` : verb
}
function asking(request: Request): ToolOutput {
  const said = 'questions' in request ? { questions: request.questions } : { asks: asksOf(request) }
  return { text: '', images: [], error: false, approval: request.id, ...said }
}
type ToolPart = Extract<OcPart, { type: 'tool' }>
const unfinished = (part: OcPart): part is ToolPart =>
  part.type === 'tool' && (part.state.status === 'pending' || part.state.status === 'running')
const helperIn = (part: ToolPart): unknown => ('metadata' in part.state ? part.state.metadata.sessionId : undefined)
function answered(input: unknown, answers: unknown, output: string): string {
  const asked = (input as { questions?: Question[] } | null)?.questions
  if (!Array.isArray(asked) || !Array.isArray(answers)) return output
  return asked
    .map((one, at) => [one.question, ...((answers[at] as string[] | undefined) ?? [])].join('\n'))
    .join('\n\n')
}
export function partOf(part: OcPart, asked?: Request): Part | null {
  if (part.type === 'text') return part.synthetic ? null : { kind: 'text', text: part.text }
  if (part.type === 'reasoning') {
    return { kind: 'thinking', text: part.text, ms: part.time.end ? part.time.end - part.time.start : 0 }
  }
  if (part.type !== 'tool') return null
  const base = { kind: 'tool' as const, id: part.callID, verb: verbOf(part.tool), args: part.state.input }
  if (asked) return { ...base, state: 'asking', result: asking(asked) }
  if (part.state.status === 'completed') {
    const { input, metadata, output } = part.state
    const said = part.tool === 'question' ? answered(input, metadata.answers, output) : output
    return { ...base, state: 'ok', result: { text: said, images: [], error: false } }
  }
  if (part.state.status === 'error') {
    return { ...base, state: 'error', result: { text: part.state.error, images: [], error: true } }
  }
  return { ...base, state: 'running' }
}
export function usageOf(info: AssistantInfo): Usage {
  return {
    input: info.tokens.input,
    cached: info.tokens.cache.read,
    output: info.tokens.output,
    reasoning: info.tokens.reasoning,
    window: null,
    cost: info.cost,
  }
}
function words(parts: readonly OcPart[]): string {
  return parts.flatMap((one) => (one.type === 'text' && !one.synthetic ? [one.text] : [])).join('\n')
}
export const wasAborted = (error: AssistantInfo['error']): boolean => error?.name === 'MessageAbortedError'
export function turnOf(message: Message, asked: ReadonlyMap<string, Request> = new Map()): Turn {
  const { info, parts } = message
  if (info.role === 'user') {
    return {
      id: info.id,
      role: 'you',
      at: info.time.created,
      draft: { text: words(parts), attachments: [] },
      parts: [],
    }
  }
  const shown = parts.flatMap((one) => {
    const part = partOf(one, asked.get(one.id))
    return part ? [part] : []
  })
  if (info.error && !wasAborted(info.error))
    shown.push({ kind: 'notice', code: 'error', text: info.error.data?.message ?? info.error.name ?? 'Failed' })
  return {
    id: info.id,
    role: 'model',
    at: info.time.created,
    parts: shown,
    provider: info.providerID,
    model: info.modelID,
    usage: usageOf(info),
    ...(info.time.completed ? { took: info.time.completed - info.time.created } : {}),
  }
}
export class Feed {
  readonly sessions = new Map<string, Session>()
  private readonly messages = new Map<string, Map<string, Message>>()
  private readonly asked = new Map<string, Request>()
  private readonly busy = new Set<string>()
  load(session: string, messages: readonly Message[], asked: readonly Request[] = []): void {
    this.messages.set(session, new Map(messages.map((one) => [one.info.id, { info: one.info, parts: [...one.parts] }])))
    for (const one of asked) if (one.sessionID === session) this.asked.set(one.id, one)
  }
  private message(info: Pick<Info, 'id' | 'sessionID'> & Partial<Info>): Message | null {
    const held = this.messages.get(info.sessionID)
    if (!held) return null
    let one = held.get(info.id)
    if (!one && 'role' in info) {
      one = { info: info as Info, parts: [] }
      held.set(info.id, one)
    }
    return one ?? null
  }
  apply(event: Event): string | null {
    switch (event.type) {
      case 'session.created':
      case 'session.updated':
        this.sessions.set(event.properties.info.id, event.properties.info)
        return event.properties.info.id
      case 'session.deleted':
        this.sessions.delete(event.properties.info.id)
        this.messages.delete(event.properties.info.id)
        return event.properties.info.id
      case 'session.status':
        if (event.properties.status.type === 'idle') this.busy.delete(event.properties.sessionID)
        else this.busy.add(event.properties.sessionID)
        return event.properties.sessionID
      case 'session.idle':
        this.busy.delete(event.properties.sessionID)
        return event.properties.sessionID
      case 'session.error':
        return event.properties.sessionID ?? null
      case 'message.updated': {
        const one = this.message(event.properties.info)
        if (one) one.info = event.properties.info
        return one ? event.properties.info.sessionID : null
      }
      case 'message.part.updated': {
        const { part } = event.properties
        const one = this.message({ id: part.messageID, sessionID: part.sessionID })
        if (!one) return null
        const at = one.parts.findIndex((held) => held.id === part.id)
        if (at < 0) one.parts.push(part)
        else one.parts[at] = part
        return part.sessionID
      }
      case 'message.part.delta': {
        const { sessionID, messageID, partID, field, delta } = event.properties
        const part = this.message({ id: messageID, sessionID })?.parts.find((held) => held.id === partID)
        if (!part || (part.type !== 'text' && part.type !== 'reasoning') || field !== 'text') return null
        part.text += delta
        return sessionID
      }
      case 'permission.asked':
      case 'question.asked':
        this.asked.set(event.properties.id, event.properties)
        return this.lineOf(event.properties.sessionID).at(-1) ?? null
      case 'permission.replied':
      case 'question.replied':
      case 'question.rejected':
        this.asked.delete(event.properties.requestID)
        return this.lineOf(event.properties.sessionID).at(-1) ?? null
    }
  }
  private lineOf(session: string): string[] {
    const line = [session]
    for (let up = this.sessions.get(session)?.parentID; up; up = this.sessions.get(up)?.parentID) line.push(up)
    return line
  }
  running(session: string): boolean {
    return this.busy.has(session)
  }
  waiting(session: string): Request[] {
    return [...this.asked.values()].filter((one) => this.lineOf(one.sessionID).includes(session))
  }
  turns(session: string): Turn[] {
    const messages = [...(this.messages.get(session)?.values() ?? [])]
    const open = messages.flatMap((one) => one.parts).filter(unfinished)
    const asked = new Map<string, Request>()
    for (const one of this.waiting(session)) {
      const line = this.lineOf(one.sessionID)
      const part =
        open.find((held) => held.messageID === one.tool?.messageID && held.callID === one.tool.callID) ??
        open.find((held) => line.includes(String(helperIn(held)))) ??
        open.at(-1)
      if (part && !asked.has(part.id)) asked.set(part.id, one)
    }
    return messages.map((one) => turnOf(one, asked))
  }
}
