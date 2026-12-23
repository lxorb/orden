import { isRecord } from '../../../platform/src/api'
import { sseJson } from '../stream'

export interface Limit {
  state: 'fine' | 'near' | 'reached'
  until: number | null
  untilWords: string | null
}
export interface ToolHeard {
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
type TurnEnd = 'end' | 'stopped' | 'error'
export interface Heard {
  text?: string
  thinking?: string
  tool?: ToolHeard
  usage?: Counted
  ended?: TurnEnd
  compacted?: boolean
  model?: string
  limit?: Limit
  trouble?: string
  signedOut?: boolean
}
export function eventIn(line: string): Record<string, unknown> | null {
  const value = sseJson(line)
  return isRecord(value) ? value : null
}
export function saysSignedOut(words: string): boolean {
  return /not logged in|please run \/login|not signed in|invalid api key|401|unauthori[sz]ed|oauth token (?:has )?expired/i.test(
    words,
  )
}
export function saysLimit(words: string): boolean {
  return /usage limit|hit your (?:usage )?limit|limit reached|rate limit/i.test(words)
}
