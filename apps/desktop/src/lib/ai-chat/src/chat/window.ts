import type { AutoCompact, ToolOutput } from '../../../ai-providers/src/api'
import { compactsAt, estimateText, PICTURE } from './usage'
import { openedAt, type Step } from './transcript'

const DEFAULT_WINDOW = 128_000
const BASE64 = /^[A-Za-z0-9+/=]+$/
export function windowOf(...known: (number | null | undefined)[]): number {
  return known.find((one): one is number => typeof one === 'number' && one > 0) ?? DEFAULT_WINDOW
}
export function limitOf(window: number, auto: AutoCompact = 'auto'): number {
  return Math.min(window, compactsAt(window, auto) ?? window)
}
export function tokensIn(body: unknown): number {
  let pictures = 0
  const text = JSON.stringify(body, (_key, value: unknown) => {
    if (typeof value !== 'string' || value.length < 4_000 || !BASE64.test(value)) return value
    pictures++
    return ''
  })
  return estimateText(text) + pictures * PICTURE
}
function cutText(text: string, most: number, said?: string): string {
  const words = estimateText(text)
  if (words <= most) return text
  let half = most * 2
  while (half > 0 && estimateText(text.slice(0, half) + text.slice(-half)) > most) half = Math.floor(half * 0.9)
  const between = `\n\n${said ?? `[about ${String(words - most)} tokens left out here]`}\n\n`
  const tail = text.length - half
  return text.slice(0, half) + between + openedAt(text, tail) + text.slice(tail)
}
function cutOutput(output: ToolOutput, most: number): ToolOutput {
  const words = estimateText(output.text)
  const pictures = output.images.length * PICTURE
  if (words + pictures <= most) return output
  const images = output.images.slice(0, Math.max(0, Math.floor(most / 2 / PICTURE)))
  const room = Math.max(0, most - images.length * PICTURE - 80)
  const left = output.images.length - images.length
  const said = [
    `[This answer was cut to fit the model’s window: about ${String(words + pictures - most)} of its ${String(words + pictures)} tokens are left out here`,
    left ? `, ${String(left)} of its pictures left out` : '',
    '. Ask for a part of it, or a narrower answer.]',
  ].join('')
  return { ...output, text: words > room ? cutText(output.text, room, said) : `${output.text}\n\n${said}`, images }
}
export function roomFor(window: number, limit: number, now: number): number {
  return Math.max(Math.floor(window / 16), Math.min(Math.floor(window / 4), limit - now))
}
export function fitOutputs<T extends { output: ToolOutput }>(results: readonly T[], room: number): T[] {
  const most = Math.floor(room / Math.max(1, results.length))
  return results.map((one) => ({ ...one, output: cutOutput(one.output, most) }))
}
function leftOut(count: number): Step {
  return {
    role: 'user',
    text: `(${String(count)} earlier messages are left out to fit the model’s window.)`,
    images: [],
  }
}
const LEAST = 200
const READS = /(?:^|__)read_(?!terminal)/
function cutTools(step: Step, most: number, reads: boolean): Step {
  if (step.role === 'tool') {
    const cut = step.results.map((one) =>
      READS.test(one.name) === reads ? { ...one, output: cutOutput(one.output, most) } : one,
    )
    return { ...step, results: cut }
  }
  if (reads || step.role !== 'assistant') return step
  const short = (_key: string, value: unknown) => (typeof value === 'string' ? cutText(value, most) : value)
  const calls = step.calls.map((one) => ({
    ...one,
    args: JSON.parse(JSON.stringify(one.args ?? {}, short)) as unknown,
  }))
  return { ...step, calls }
}
export function cutToFit(steps: readonly Step[], size: (steps: Step[]) => number, most: number): Step[] {
  let kept = [...steps]
  for (const reads of [true, false]) {
    if (size(kept) <= most) break
    const whole = kept
    const cut = (each: number) => whole.map((one) => cutTools(one, each, reads))
    let low = LEAST
    for (let high = most; high > low * 1.1;) {
      const each = Math.floor(Math.sqrt(low * high))
      if (size(cut(each)) <= most) low = each
      else high = each
    }
    kept = cut(low)
  }
  return kept
}
export function fitSteps(steps: readonly Step[], size: (steps: Step[]) => number, most: number): Step[] {
  const cut = cutToFit(steps, size, most)
  if (size(cut) <= most) return cut
  const head = cut[0]?.role === 'compacted' || isSummary(cut[0]) ? 1 : 0
  let kept = cut
  for (let dropped = 0; dropped <= cut.length - head; dropped++) {
    if (cut[head + dropped]?.role === 'tool') continue
    kept = [...cut.slice(0, head), ...(dropped ? [leftOut(dropped)] : []), ...cut.slice(head + dropped)]
    if (size(kept) <= most) return kept
  }
  return kept
}
function isSummary(step: Step | undefined): boolean {
  return step?.role === 'user' && step.text.startsWith('<summary of=')
}
