import type { Call } from '../ui/session'

export interface Session {
  start: number
  end: number
  calls: Call[]
}
export const SESSION_GAP = 30 * 60 * 1000
export function sessionsOf(calls: readonly Call[], agent: string): Session[] {
  const sessions: Session[] = []
  for (const call of calls.filter((one) => one.agent === agent).sort((a, b) => a.at - b.at)) {
    const last = sessions.at(-1)
    if (last && call.at - last.end <= SESSION_GAP) {
      last.calls.push(call)
      last.end = call.at
    } else {
      sessions.push({ start: call.at, end: call.at, calls: [call] })
    }
  }
  return sessions.reverse()
}
