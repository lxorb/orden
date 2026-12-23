import { isClock, todayOf } from '@orden/bases'
import { isDate } from '@orden/markdown/task-line'
import { complete, type Message, type Provider } from '../../ai-providers/src/api'
import { isPriority } from '../../tasks-model/src/api'
import type { Entry } from './entry'

const ASK =
  'Turn the reader’s sentence into one task. Reply with one JSON object and nothing else: {"text": the task in a few words, in the sentence’s language, "tags": the labels from the list given that fit, or [], "start": the first day it can be done on (YYYY-MM-DD) or null, "startTime": the time it starts on that day (HH:MM) or null, "deadline": the day it must be done by (YYYY-MM-DD) or null, "deadlineTime": the time it is due on that day (HH:MM) or null, "priority": 1 urgent, 2 high, 3 medium or 4 none}.'
export function entryMessages(said: string, tags: readonly string[], today: string, zone: string): Message[] {
  const day = new Date(`${today}T12:00:00Z`).toLocaleDateString('en', {
    weekday: 'long',
    timeZone: 'UTC',
  })
  const context = `Today is ${day}, ${today}, in ${zone}.\nLabels: ${JSON.stringify(tags)}`
  return [
    { role: 'system', content: ASK },
    { role: 'user', content: `${context}\n\n${said}` },
  ]
}
export function entryFrom(reply: string, said: string, tags: readonly string[]): Entry {
  const json = reply.slice(reply.indexOf('{'), reply.lastIndexOf('}') + 1)
  const read = JSON.parse(json) as Record<string, unknown>
  const named = Array.isArray(read.tags) ? read.tags.map((one) => String(one).replace(/^#/, '')) : []
  const { start, startTime, deadline, deadlineTime } = read
  const priority = 4 - Number(read.priority)
  return {
    title: typeof read.text === 'string' && read.text.trim() ? read.text.trim() : said,
    labels: tags.filter((one) => named.includes(one)),
    ...(typeof start === 'string' && isDate(start) ? { start, startTime: isClock(startTime) ? startTime : null } : {}),
    ...(typeof deadline === 'string' && isDate(deadline)
      ? { deadline, deadlineTime: isClock(deadlineTime) ? deadlineTime : null }
      : {}),
    ...(isPriority(priority) ? { priority } : {}),
  }
}
export async function askedEntry(provider: Provider, said: string, tags: readonly string[]): Promise<Entry> {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const messages = entryMessages(said, tags, todayOf(), zone)
  const reply = await complete({ provider, model: provider.model, messages })
  return entryFrom(reply, said, tags)
}
