import { linkedAnswer } from '../retrieve'
import type { Thread } from '../../../ai-providers/src/api'
import { textOf } from '../chat/transcript'
import { sourcesFor } from './citations'

function quoted(text: string): string {
  return text
    .trim()
    .split('\n')
    .map((line) => (line ? `> ${line}` : '>'))
    .join('\n')
}
export function threadMarkdown(thread: Thread, untitled: string): string {
  const blocks = [`# ${thread.title.trim() || untitled}`]
  thread.turns.forEach((turn, at) => {
    if (turn.role === 'you') {
      const text = turn.draft?.text ?? ''
      if (text.trim()) blocks.push(quoted(text))
      return
    }
    const words = linkedAnswer(textOf(turn.parts).trim(), sourcesFor(thread.turns, at))
    if (words) blocks.push(words)
  })
  return `${blocks.join('\n\n')}\n`
}
