import { inert } from '@orden/chats/agent'
import type { Message } from '../providers'

export const TAGS = ['instructions', 'conversation', 'user', 'assistant'] as const
const OWN = new RegExp(String.raw`^\s*[/\u2215\u2044]?\s*(?:${TAGS.join('|')})(?![\w.-])`)
const block = (tag: (typeof TAGS)[number], body: string) => `<${tag}>\n${body}\n</${tag}>`
export function promptFor(messages: readonly Message[]): string {
  const rules: string[] = []
  const said: string[] = []
  for (const { role, content } of messages) {
    const words = inert(content, OWN)
    if (role === 'system') rules.push(words)
    else said.push(block(role, words))
  }
  const question = said.pop()
  return [
    ...(rules.length ? [block('instructions', rules.join('\n\n'))] : []),
    ...(said.length ? [block('conversation', said.join('\n'))] : []),
    ...(question ? [question] : []),
  ].join('\n\n')
}
