import type { Compacted, Message, Thread } from '../../../ai-providers/src/api'
import { outputText, readOutside, type Step, stepsOf, summaryOf, summed } from '../chat/transcript'
import { estimateText, PICTURE } from '../chat/usage'
import { cutTools, limitOf } from '../chat/window'

const PER_MESSAGE = 8
export const sizeOf = (all: Message[], pictures = 0) =>
  all.reduce((sum, one) => sum + estimateText(one.content) + PER_MESSAGE, pictures * PICTURE)
function saidIn(step: Step): Message[] {
  if (step.role === 'user') {
    const pictures = step.images.length ? `\n[${step.images.length} picture(s)]` : ''
    return [{ role: 'user', content: step.text + pictures }]
  }
  if (step.role === 'tool')
    return step.results.map(({ name, output }) => ({
      role: 'assistant',
      content: `(${name} answered) ${outputText(output)}`,
    }))
  if (step.role !== 'assistant') return []
  const calls = step.calls.map(({ name, args }) => `(called ${name} ${JSON.stringify(args)})`)
  return [{ role: 'assistant', content: [step.text, ...calls].filter(Boolean).join('\n') }]
}
const stepsIn = (thread: Thread) => stepsOf(thread, 'completions', '')
export const messagesOf = (thread: Thread): Message[] => stepsIn(thread).flatMap(saidIn)
export const picturesOf = (thread: Thread) => stepsIn(thread).flatMap((one) => (one.role === 'user' ? one.images : []))
export async function summing(
  thread: Thread,
  window: number,
  prompt: string,
  ask: (messages: Message[]) => Promise<string>,
): Promise<Compacted> {
  const asked: Message = { role: 'user', content: prompt }
  const most = limitOf(window) - sizeOf([asked])
  const whole = messagesOf(thread)
  let left = sizeOf(whole) <= most ? whole : stepsIn(thread).flatMap((one) => saidIn(cutTools(one, window)))
  for (let least = 1; ; least = 2) {
    const part: Message[] = []
    let room = most
    for (const one of left) {
      room -= sizeOf([one])
      if (room < 0 && part.length >= least) break
      part.push(one)
    }
    const made = summed(thread.model, await ask([...part, asked]))
    if (part.length === left.length) return made
    left = [{ role: 'user', content: summaryOf(made, readOutside(thread.turns)) ?? '' }, ...left.slice(part.length)]
  }
}
