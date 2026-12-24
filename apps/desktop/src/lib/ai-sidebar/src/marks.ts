import { type SessionState, STATES } from '../../ai-providers/src/api'

export interface Marks {
  unread: boolean
  state: SessionState
}
export function rowName(title: string, marks: Marks): string {
  let name = title || 'Untitled'
  if (marks.unread) name = `${name}, unread`
  return `${name}, ${STATES[marks.state].word.toLowerCase()}`
}
