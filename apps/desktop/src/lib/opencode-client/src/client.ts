import { invoke } from '../../platform/src/api'
import { Channel } from '../../crate/src/api'
import type {
  Agent,
  AuthMethod,
  Authorization,
  Event,
  Message,
  PermissionRequest,
  Providers,
  QuestionRequest,
  Reply,
  Session,
} from './types'

export type Preset = 'approve' | 'auto' | 'full'
export interface Asking {
  agent?: string
  system?: string
  providerID?: string
  modelID?: string
}
export interface Status {
  state: string
  port: number | null
}
interface Answer {
  status: number
  body: unknown
}
export type Call = (method: string, path: string, body?: unknown) => Promise<Answer>
const viaApp: Call = (method, path, body) =>
  invoke<Answer>('opencode_call', { method, path, ...(body === undefined ? {} : { body }) })
function said(body: unknown): string {
  if (typeof body === 'string') return body
  const fields = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {}
  const data = typeof fields.data === 'object' && fields.data !== null ? (fields.data as Record<string, unknown>) : {}
  const message = data.message ?? fields.message ?? fields.error
  return typeof message === 'string' ? message : JSON.stringify(body)
}
export class OpenCode {
  constructor(private readonly call: Call = viaApp) {}
  private async asked<T>(method: string, path: string, body?: unknown): Promise<T> {
    const answer = await this.call(method, path, body)
    if (answer.status >= 400) throw new Error(`OpenCode ${String(answer.status)}: ${said(answer.body)}`)
    return answer.body as T
  }
  sessions(): Promise<Session[]> {
    return this.asked('GET', '/session')
  }
  session(title?: string): Promise<Session> {
    return this.asked('POST', '/session', title ? { title } : {})
  }
  rename(id: string, title: string): Promise<Session> {
    return this.asked('PATCH', `/session/${id}`, { title })
  }
  ofChat(id: string, chat: string): Promise<Session> {
    return this.asked('PATCH', `/session/${id}`, { metadata: { orden: chat } })
  }
  remove(id: string): Promise<boolean> {
    return this.asked('DELETE', `/session/${id}`)
  }
  messages(id: string): Promise<Message[]> {
    return this.asked('GET', `/session/${id}/message`)
  }
  prompt(id: string, text: string, how: Asking = {}): Promise<void> {
    const model = how.providerID && how.modelID ? { model: { providerID: how.providerID, modelID: how.modelID } } : {}
    return this.asked('POST', `/session/${id}/prompt_async`, {
      parts: [{ type: 'text', text }],
      ...(how.agent ? { agent: how.agent } : {}),
      ...(how.system ? { system: how.system } : {}),
      ...model,
    })
  }
  summarize(id: string, providerID: string, modelID: string): Promise<boolean> {
    return this.asked('POST', `/session/${id}/summarize`, { providerID, modelID })
  }
  revert(id: string, messageID: string): Promise<Session> {
    return this.asked('POST', `/session/${id}/revert`, { messageID })
  }
  abort(id: string): Promise<boolean> {
    return this.asked('POST', `/session/${id}/abort`)
  }
  async busy(id: string): Promise<boolean> {
    const all = await this.asked<Record<string, { type: string } | undefined>>('GET', '/session/status')
    return (all[id]?.type ?? 'idle') !== 'idle'
  }
  permissions(): Promise<PermissionRequest[]> {
    return this.asked('GET', '/permission')
  }
  reply(id: string, reply: Reply, message?: string): Promise<boolean> {
    return this.asked('POST', `/permission/${id}/reply`, { reply, ...(message ? { message } : {}) })
  }
  questions(): Promise<QuestionRequest[]> {
    return this.asked('GET', '/question')
  }
  answer(id: string, answers: readonly (readonly string[])[]): Promise<boolean> {
    return this.asked('POST', `/question/${id}/reply`, { answers })
  }
  dismiss(id: string): Promise<boolean> {
    return this.asked('POST', `/question/${id}/reject`)
  }
  agents(): Promise<Agent[]> {
    return this.asked('GET', '/agent')
  }
  authMethods(): Promise<Record<string, AuthMethod[]>> {
    return this.asked('GET', '/provider/auth')
  }
  authorize(provider: string, method: number): Promise<Authorization> {
    return this.asked('POST', `/provider/${provider}/oauth/authorize`, { method })
  }
  authorized(provider: string, method: number, code?: string): Promise<boolean> {
    return this.asked(
      'POST',
      `/provider/${provider}/oauth/callback`,
      code === undefined ? { method } : { method, code },
    )
  }
  providers(): Promise<Providers> {
    return this.asked('GET', '/provider')
  }
}
export const opencode = new OpenCode()
let preset: Preset | null = null
export function startOpenCode(config: unknown, chosen: Preset): Promise<Status> {
  preset = chosen
  return invoke<Status>('opencode_start', { config, preset: chosen })
}
export function restartOpenCode(config: unknown, chosen: Preset): Promise<Status> {
  preset = chosen
  return invoke<Status>('opencode_restart', { config, preset: chosen })
}
export async function reconfigureOpenCode(config: unknown): Promise<void> {
  if (preset === null || (await openCodeStatus()).state === 'off') return
  await restartOpenCode(config, preset)
}
export function openCodeStatus(): Promise<Status> {
  return invoke<Status>('opencode_status')
}
export function stopOpenCode(): Promise<Status> {
  return invoke<Status>('opencode_stop')
}
export function isEvent(value: unknown): value is Event {
  if (typeof value !== 'object' || value === null) return false
  const fields = value as Record<string, unknown>
  return typeof fields.type === 'string' && typeof fields.properties === 'object' && fields.properties !== null
}
export async function followEvents(on: (event: Event) => void): Promise<() => Promise<void>> {
  const events = new Channel<unknown>()
  events.onmessage = (value) => {
    if (isEvent(value)) on(value)
  }
  await invoke('opencode_events_start', { events })
  return () => invoke('opencode_events_stop').then(() => undefined)
}
