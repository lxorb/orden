import type { Compacted, Message, Thread } from '../../../ai-providers/src/api'
import { outputText, readOutside, type Step, stepsOf, summaryOf, summed } from '../chat/transcript'
import { estimateText } from '../chat/usage'
import { cutTools, limitOf } from '../chat/window'

const PER_MESSAGE = 8
export const sizeOf = (one: Message) => estimateText(one.content) + PER_MESSAGE
function saidIn(step: Step): Message[] {
  if (step.role === 'user') return [{ role: 'user', content: step.text }]
  if (step.role === 'tool')
    return step.results.map(({ name, output }) => ({
      role: 'assistant',
      content: `(${name} answered) ${outputText(output)}`,
    }))
  if (step.role !== 'assistant') return []
  const calls = step.calls.map(({ name, args }) => `(called ${name} ${JSON.stringify(args)})`)
  return [{ role: 'assistant', content: [step.text, ...calls].filter(Boolean).join('\n') }]
}
export async function summing(
  thread: Thread,
  window: number,
  prompt: string,
  ask: (messages: Message[]) => Promise<string>,
): Promise<Compacted> {
  const asked: Message = { role: 'user', content: prompt }
  const most = limitOf(window) - sizeOf(asked)
  const steps = stepsOf(thread, 'completions', '')
  const whole = steps.flatMap(saidIn)
  const fits = whole.reduce((sum, one) => sum + sizeOf(one), 0) <= most
  let left = fits ? whole : steps.flatMap((one) => saidIn(cutTools(one, window)))
  for (let least = 1; ; least = 2) {
    const part: Message[] = []
    let room = most
    for (const one of left) {
      room -= sizeOf(one)
      if (room < 0 && part.length >= least) break
      part.push(one)
    }
    const made = summed(thread.model, await ask([...part, asked]))
    if (part.length === left.length) return made
    left = [{ role: 'user', content: summaryOf(made, readOutside(thread.turns)) ?? '' }, ...left.slice(part.length)]
  }
}
