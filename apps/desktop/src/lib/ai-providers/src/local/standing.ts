import { isRecord } from '../../../platform/src/api'
import type { LocalKind } from '../providers'
import { text } from '../read'
import { sseJson } from '../stream'

export interface Said {
  program: string
  out: string
  code: number | null
  err: string
  timedOut: boolean
}
export interface Standing {
  state: 'missing' | 'out' | 'in' | 'unknown'
  program: string | null
  plan: string | null
  account: string | null
}
export function saidIn(one: unknown): Said | null {
  if (!isRecord(one) || typeof one.program !== 'string') return null
  return {
    program: one.program,
    out: text(one.out),
    code: typeof one.code === 'number' ? one.code : null,
    err: text(one.err),
    timedOut: one.timedOut === true,
  }
}
function titled(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1)
}
export function standingOf(kind: LocalKind, said: Said | null): Standing {
  if (!said) return { state: 'missing', program: null, plan: null, account: null }
  const base = { program: said.program, plan: null, account: null }
  if (said.timedOut) return { ...base, state: 'unknown' }
  if (kind === 'gemini-cli') return geminiStanding(said, base)
  return kind === 'claude-code' ? claudeStanding(said, base) : codexStanding(said, base)
}
const GEMINI_PLANS: Record<string, string> = { 'api-key': 'API key', vertex: 'Vertex AI' }
function geminiStanding(said: Said, base: Omit<Standing, 'state'>): Standing {
  const status = sseJson(said.out)
  if (!isRecord(status)) return { ...base, state: 'unknown' }
  if (status.signedIn !== true) return { ...base, state: 'out' }
  return {
    ...base,
    state: 'in',
    plan: GEMINI_PLANS[text(status.method)] ?? null,
    account: text(status.email) || null,
  }
}
function claudeStanding(said: Said, base: Omit<Standing, 'state'>): Standing {
  const status = sseJson(said.out)
  if (!isRecord(status)) return { ...base, state: said.code === 0 ? 'unknown' : 'out' }
  if (status.loggedIn !== true) return { ...base, state: 'out' }
  const subscription = text(status.subscriptionType)
  const method = text(status.authMethod)
  return {
    ...base,
    state: 'in',
    plan: subscription ? titled(subscription) : method && method !== 'claude.ai' ? 'API key' : null,
    account: text(status.email) || null,
  }
}
function codexStanding(said: Said, base: Omit<Standing, 'state'>): Standing {
  const words = `${said.out}\n${said.err}`
  if (/not logged in/i.test(words)) return { ...base, state: 'out' }
  if (/logged in using chatgpt/i.test(words)) return { ...base, state: 'in', plan: 'ChatGPT' }
  if (/logged in using an api key/i.test(words)) return { ...base, state: 'in', plan: 'API key' }
  return { ...base, state: said.code === 0 ? 'in' : 'out' }
}
