import { type Api, type Effort, effortsOf as ordered, isEffort, SCALE } from '../../../ai-providers/src/api'

export { isEffort, ordered, SCALE }
const SPELLED = new Map<string, Effort>([
  ['extra', 'xhigh'],
  ['x-high', 'xhigh'],
  ['none', 'off'],
])
export function effortNamed(typed: string): Effort | null {
  const word = typed.trim().toLowerCase()
  return SPELLED.get(word) ?? (isEffort(word) ? word : null)
}
export function wireEffort(api: Api, effort: Effort): string | null {
  if (effort === 'auto') return null
  if (api === 'anthropic') return effort === 'off' || effort === 'minimal' ? null : effort
  if (api === 'gemini') {
    if (effort === 'off' || effort === 'minimal') return 'minimal'
    return effort === 'xhigh' || effort === 'max' ? 'high' : effort
  }
  return effort === 'off' ? 'none' : effort
}
export function nextEffort(current: Effort, offered: readonly Effort[]): Effort {
  const levels = ordered(offered)
  const at = levels.indexOf(current)
  return levels[(at + 1) % levels.length] ?? 'auto'
}
export function nearest(refused: Effort, offered: readonly Effort[]): Effort {
  const at = SCALE.indexOf(refused)
  const left = ordered(offered).filter((one) => one !== refused && one !== 'auto')
  let best: Effort = 'auto'
  let distance = Infinity
  for (const one of left) {
    const away = Math.abs(SCALE.indexOf(one) - at)
    if (away < distance) {
      best = one
      distance = away
    }
  }
  return best
}
export function within(effort: Effort, offered: readonly Effort[]): Effort {
  return ordered(offered).includes(effort) ? effort : nearest(effort, offered)
}
export function refusesEffort(said: string, param?: string): boolean {
  if (param && /effort/i.test(param)) return true
  return /\beffort\b|reasoning[._]effort|thinking[._ ]?level/i.test(said)
}
export function refusesReasoning(said: string, param?: string): boolean {
  if (param && /^reasoning(?:\.summary)?$/i.test(param)) return true
  return /reasoning\.summary|reasoning is not supported|does not support reasoning|unsupported parameter: 'reasoning'|thinking is not supported|does not support thinking|thinking_?config/i.test(
    said,
  )
}
export function supportedIn(said: string): Effort[] | null {
  const list = /supported values are:?([^.]*)/i.exec(said)?.[1] ?? ''
  const words = [...list.matchAll(/'([a-z]+)'/gi)].map((one) => one[1])
  return words.some((one) => one === 'none' || isEffort(one)) ? ordered(words) : null
}
export function takesNoEffort(said: string, code?: string): boolean {
  return code === 'unsupported_parameter' || /unsupported parameter/i.test(said)
}
