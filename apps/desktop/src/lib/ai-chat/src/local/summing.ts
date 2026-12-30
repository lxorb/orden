import {
  type Compacted,
  complete,
  isLocal,
  localCli,
  type Message,
  type Provider,
  type Thread,
  type Turn,
} from '../../../ai-providers/src/api'
import { compacting, whileCompacting } from '../chat/compacting'
import { outputText, readOutside, type Step, stepsOf, summaryOf, summaryPrompt, summed } from '../chat/transcript'
import { estimateText, PICTURE, spend } from '../chat/usage'
import { cutToFit, limitOf } from '../chat/window'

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
interface Summing {
  provider: Provider
  thread: Thread
  turns: Turn[]
  window: number
  focus?: string | undefined
}
export const summarized = (of: Summing, signal: AbortSignal): Promise<Compacted> =>
  whileCompacting(of.thread.id, signal, () => inParts(of, signal))
async function inParts(of: Summing, signal: AbortSignal): Promise<Compacted> {
  const { provider, window } = of
  const thread = { ...of.thread, turns: of.turns }
  const { model } = thread
  const spent = (tokens: Parameters<typeof spend>[1]) => spend(of.thread, tokens, 'compaction')
  const asked: Message = { role: 'user', content: summaryPrompt(of.focus) }
  const most = limitOf(window) - sizeOf([asked])
  let left = cutToFit(stepsIn(thread), (all) => sizeOf(all.flatMap(saidIn)), most).flatMap(saidIn)
  const whole = sizeOf(left)
  let share = 0
  for (let least = 1; ; least = 2) {
    const part: Message[] = []
    let room = most
    for (const one of left) {
      room -= sizeOf([one])
      if (room < 0 && part.length >= least) break
      part.push(one)
    }
    const rest = left.slice(part.length)
    if (rest.length || share) compacting.reached(of.thread.id, share)
    const all = [...part, asked]
    const messages: Message[] = isLocal(provider.kind) ? all : [{ role: 'user', content: localCli.promptFor(all) }]
    const made = summed(model, await complete({ provider, model, messages, signal, spent }))
    if (!rest.length) return made
    share = 1 - sizeOf(rest) / whole
    left = [{ role: 'user', content: summaryOf(made, readOutside(thread.turns)) ?? '' }, ...rest]
  }
}
