import { chatStore } from '../../ai-chat/src/api'
import { ai, type Part, type Turn } from '../../ai-providers/src/api'
import { PAGE, ROUTES } from './space'

export async function talkOf(title: string) {
  const { chat } = await chatStore()
  if (!ai.providers.length) {
    const added = ai.add('compatible')
    ai.update(added.id, { baseUrl: 'https://ai.orden.so', model: 'assistant' })
  }
  chat.newThread()
  const { thread } = chat
  if (thread) thread.title = title
  let told = ''
  return {
    id: thread?.id,
    tell(turns: Turn[], busy: boolean) {
      const { thread } = chat
      if (!thread) return
      const key = JSON.stringify(turns)
      if (key !== told) {
        told = key
        thread.turns = turns
        chat.touched(thread)
      }
      if (chat.running.length > 0 !== busy) chat.running = busy ? [thread.id] : []
    },
  }
}
export type Talk = Awaited<ReturnType<typeof talkOf>>
export const asked = (text: string): Turn => ({
  id: 'demo-0',
  role: 'you',
  at: 0,
  parts: [{ kind: 'text', text }],
  draft: { text, attachments: [] },
})
export const answered = (...parts: Part[]): Turn => ({ id: 'demo-1', role: 'model', at: 0, parts })
const tool = (id: string, verb: string, args: unknown): Part => ({ kind: 'tool', id, verb, args, state: 'ok' })
const page = location.origin + PAGE
const url = location.origin + ROUTES
export const DONE: Turn[] = [
  asked('Find the weekend routes on the Kestrel page and put each one on my todos for Saturday.'),
  answered(
    { kind: 'thinking', text: 'The routes live on their own page.', ms: 900 },
    tool('open', 'browser_navigate', { url, from: page }),
    tool('read', 'browser_read', { url }),
    tool('one', 'add_task', { text: 'River loop, 14 km on Saturday' }),
    tool('two', 'add_task', { text: 'Old town, 9 km on Saturday' }),
    tool('three', 'add_task', { text: 'Harbour, 21 km on Saturday' }),
    { kind: 'text', text: 'Done: River loop, Old town and Harbour are on your todos for Saturday.' },
  ),
]
