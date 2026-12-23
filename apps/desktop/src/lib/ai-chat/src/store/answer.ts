import type { Draft } from '../../../ai-providers/src/api'

export interface LiveAnswer {
  at: 'claiming' | 'answering'
  stopper: AbortController
  sent: Draft | null
  follows: boolean
  lost: boolean
  stopped: boolean
  steering: readonly string[]
}
export type Answer = LiveAnswer | { at: 'limited' | 'waiting'; until: number }
export type AnswerEvent =
  | { type: 'begin'; stopper: AbortController; sent: Draft | null; follows: boolean }
  | { type: 'claimed' | 'asked' | 'lost' | 'stop' | 'wait' | 'unwait' | 'forget' }
  | { type: 'steer' | 'steered'; text: string }
  | { type: 'end'; until: number | null }

export const isLive = (one: Answer | undefined): one is LiveAnswer => one?.at === 'claiming' || one?.at === 'answering'
export function nextAnswer(now: Answer | undefined, event: AnswerEvent): Answer | undefined {
  if (event.type === 'begin') {
    const { stopper, sent, follows } = event
    return isLive(now) ? now : { at: 'claiming', stopper, sent, follows, lost: false, stopped: false, steering: [] }
  }
  if (!now) return undefined
  if (!isLive(now)) {
    if (event.type === 'wait') return { at: 'waiting', until: now.until }
    if (event.type === 'unwait') return { at: 'limited', until: now.until }
    return event.type === 'forget' ? undefined : now
  }
  switch (event.type) {
    case 'claimed':
      return { ...now, at: 'answering' }
    case 'asked':
      return { ...now, sent: null }
    case 'lost':
      return { ...now, lost: true }
    case 'stop':
      return { ...now, stopped: true }
    case 'steer':
      return { ...now, steering: [...now.steering, event.text] }
    case 'steered': {
      const taken = now.steering.indexOf(event.text)
      return taken < 0 ? now : { ...now, steering: now.steering.filter((_, at) => at !== taken) }
    }
    case 'end':
      return event.until === null ? undefined : { at: 'limited', until: event.until }
    case 'wait':
    case 'unwait':
    case 'forget':
      return now
  }
}
