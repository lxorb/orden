import type { Draft } from '../../../ai-providers/src/api'

interface Asking {
  stopper: AbortController
  sent: Draft | null
  follows: boolean
}
type Kept = Promise<void> | null
type LiveAnswer =
  | (Asking & { at: 'sending'; after: Kept })
  | (Asking & { at: 'answering' })
  | (Asking & { at: 'stopping'; stopped: boolean; lost: boolean })
export type Answer =
  LiveAnswer | { at: 'ended'; kept: Promise<void> } | { at: 'limited' | 'waiting'; until: number; kept: Kept }
export type AnswerEvent =
  | (Asking & { type: 'begin' })
  | { type: 'claimed' | 'asked' | 'lost' | 'stop' | 'wait' | 'unwait' | 'forget' }
  | { type: 'end'; until: number | null }
  | { type: 'keeping' | 'kept'; kept: Promise<void> }

const LIVE = ['sending', 'answering', 'stopping']
export const isLive = (one: Answer | undefined): one is LiveAnswer => !!one && LIVE.includes(one.at)
export const cutBy = (one: Answer | undefined): { stopped: boolean; lost: boolean } =>
  one?.at === 'stopping' ? one : { stopped: false, lost: false }
const over = (kept: Kept): Answer | undefined => (kept ? { at: 'ended', kept } : undefined)

function nextLive(now: LiveAnswer, event: AnswerEvent): Answer | undefined {
  const { stopper, sent, follows } = now
  const cut = (how: 'stopped' | 'lost'): Answer => ({
    at: 'stopping',
    stopper,
    sent,
    follows,
    ...cutBy(now),
    [how]: true,
  })
  if (event.type === 'claimed') return now.at === 'sending' ? { at: 'answering', stopper, sent, follows } : now
  if (event.type === 'asked') return { ...now, sent: null }
  if (event.type === 'stop') return cut('stopped')
  if (event.type === 'lost') return cut('lost')
  if (event.type !== 'end') return now
  return event.until === null ? undefined : { at: 'limited', until: event.until, kept: null }
}
export function nextAnswer(now: Answer | undefined, event: AnswerEvent): Answer | undefined {
  if (isLive(now)) return nextLive(now, event)
  const kept = now?.kept ?? null
  if (event.type === 'begin') {
    const { stopper, sent, follows } = event
    return { at: 'sending', stopper, sent, follows, after: kept }
  }
  const until = now && 'until' in now ? now.until : null
  if (event.type === 'keeping' || (event.type === 'kept' && event.kept === kept)) {
    const left = event.type === 'keeping' ? event.kept : null
    return now && 'until' in now ? { ...now, kept: left } : over(left)
  }
  if (until === null) return now
  if (event.type === 'wait') return { at: 'waiting', until, kept }
  if (event.type === 'unwait') return { at: 'limited', until, kept }
  return event.type === 'forget' ? over(kept) : now
}
