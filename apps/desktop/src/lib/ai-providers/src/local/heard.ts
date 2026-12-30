import { record } from '../read'
import { sseJson } from '../stream'

export interface Limit {
  state: 'fine' | 'near' | 'reached'
  until: number | null
  untilWords: string | null
}
interface ToolHeard {
  id: string
  name: string
  args?: unknown
  done?: { text: string; error: boolean }
}
export interface Counted {
  input?: number
  cached?: number
  output?: number
  reasoning?: number
  window?: number
}
export interface Spent {
  input: number
  cached: number
  output: number
}
export interface Heard {
  text?: string
  thinking?: string
  tool?: ToolHeard
  helper?: { id: string; step: string }
  usage?: Counted
  spent?: Spent
  total?: Spent
  ended?: 'end' | 'stopped' | 'error'
  compacting?: boolean
  compacted?: string
  model?: string
  limit?: Limit
  trouble?: string
  signedOut?: boolean
}
export interface Standing {
  state: 'missing' | 'out' | 'in' | 'unknown'
  program: string | null
  plan: string | null
  account: string | null
}
export type SignIn = Pick<Standing, 'state'> & Partial<Standing>
export const REACHED: Limit = { state: 'reached', until: null, untilWords: null }
const SIGNED_OUT =
  /not logged in|please run \/login|not signed in|invalid api key|401|unauthori[sz]ed|oauth token (?:has )?expired/i
const LIMITED = /usage limit|hit your (?:usage )?limit|limit reached|rate limit/i
export const eventIn = (line: string): Record<string, unknown> => record(sseJson(line))
export function troubled(words: string, signedOut = false, limited = false, untilWords: string | null = null): Heard {
  return {
    trouble: words,
    ...(signedOut || SIGNED_OUT.test(words) ? { signedOut: true } : {}),
    ...(limited || LIMITED.test(words) ? { limit: { ...REACHED, untilWords } } : {}),
  }
}
