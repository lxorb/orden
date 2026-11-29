export type Level = 'urgent' | 'important' | 'if-time' | 'unimportant'
export const LEVELS: readonly Level[] = ['urgent', 'important', 'if-time', 'unimportant']
export const isLevel = (value: unknown): value is Level =>
  typeof value === 'string' && (LEVELS as readonly string[]).includes(value)
export interface Assigned {
  level: Level
  by: 'ai' | 'reader'
  at: number
}
export interface Lesson {
  title: string
  from: string
  words: string
  level: Level
}
export interface Said {
  from: string
  words: string
  mine: boolean
}
const MEANING: Record<Level, string> = {
  urgent: 'needs a reaction as fast as possible, e.g. the house is burning',
  important: 'should definitely be answered, but not immediately',
  'if-time': 'unsure, but has some importance, e.g. information to read tomorrow',
  unimportant: 'can be ignored, e.g. a reel, a newsletter, an advert',
}
const MOST_WORDS = 600
function clip(text: string, most: number): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length > most ? `${flat.slice(0, most)}…` : flat
}
export function priorityAsk(
  title: string,
  said: readonly Said[],
  lessons: readonly Lesson[],
): { role: 'system' | 'user'; content: string }[] {
  const levels = LEVELS.map((level) => `- ${level}: ${MEANING[level]}`).join('\n')
  const taught = lessons
    .slice(-12)
    .map((one) => `- "${clip(one.title, 80)}" from ${clip(one.from, 60)}: "${clip(one.words, 160)}" -> ${one.level}`)
    .join('\n')
  const lines = said
    .slice(-8)
    .map((one) => `${one.mine ? 'Me' : clip(one.from, 60)}: ${clip(one.words, MOST_WORDS)}`)
    .join('\n')
  return [
    {
      role: 'system',
      content: `You sort the reader's conversations by how soon they need the reader. Answer with exactly one of these words and nothing else:\n${levels}${taught ? `\n\nThe reader corrected these before; follow their judgement:\n${taught}` : ''}`,
    },
    { role: 'user', content: `Conversation: ${clip(title, 120)}\n\n${lines}` },
  ]
}
export function levelIn(reply: string): Level | null {
  const said = reply.toLowerCase().replace(/[^a-z-]+/g, ' ')
  const found = LEVELS.map((level) => ({ level, at: said.search(new RegExp(`\\b${level}\\b`)) }))
    .filter((one) => one.at >= 0)
    .sort((a, b) => a.at - b.at)[0]
  return found?.level ?? (said.includes('if time') ? 'if-time' : null)
}
export interface Waiting {
  level: Level | null
  since: number | null
}
export function byPriority(a: Waiting, b: Waiting): number {
  const rank = (one: Waiting) => (one.level ? LEVELS.indexOf(one.level) : LEVELS.length)
  return rank(a) - rank(b) || (a.since ?? Infinity) - (b.since ?? Infinity)
}
