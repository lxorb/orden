import type { EngineEvent, Part, Stop, Thread, Turn } from '../../../ai-providers/src/api'
import { message } from '../../../ui-kit/src/api'
import { noticeWords } from '../chat/notices'
import type { Ended } from '../commands/types'

export const endedBy = (stop: Stop): Ended => ({ stop, turn: null })
export const refused = (error: unknown): Ended => ({
  ...endedBy('error'),
  error: message(error, 'The model did not answer.'),
})
export const fell =
  (signal: AbortSignal) =>
  (error: unknown): Ended =>
    signal.aborted ? endedBy('stopped') : refused(error)
export function endedAfter(ended: Ended, event: EngineEvent): Ended {
  if (event.type === 'turn') return event.turn.role === 'model' ? { ...ended, turn: event.turn } : ended
  if (event.type === 'limit') return { ...ended, limit: event.limit }
  if (event.type !== 'done') return ended
  return { ...ended, stop: event.stop, ...(event.error === undefined ? {} : { error: event.error }) }
}
export function cutShort({ stop, turn }: Ended): string | null {
  if (stop !== 'max_tokens' && stop !== 'steps' && stop !== 'refusal') return null
  const said = turn?.parts.flatMap((one) => (one.kind === 'notice' && one.code === stop ? one.text : [])).join('')
  return noticeWords({ code: stop, text: said ?? '' })
}
export const isSaid = (part: Part): boolean => part.kind === 'text' || part.kind === 'tool'
export const hasAnswer = (turns: readonly Turn[] = []): boolean => {
  const asked = turns.map((one) => one.role === 'you' && !one.steered).lastIndexOf(true)
  return turns.slice(asked + 1).some((one) => one.parts.some(isSaid))
}
export function stillAsking(thread: Thread, turn: string): boolean {
  return askingIn(thread.turns.filter((one) => one.id === turn)).length > 0
}
export const askingIn = (turns: readonly Turn[]): Extract<Part, { kind: 'tool' }>[] =>
  turns.flatMap(({ parts }) => parts.flatMap((part) => (part.kind === 'tool' && part.state === 'asking' ? [part] : [])))
