import { log } from './log'
import { isNumber, isRecord, isString } from './stored'
import { asking, isNative } from './tauri'

const STALL = 1000
const MOST = 3
type Timed = Pick<PerformanceEntry, 'duration'>
interface Script extends Timed {
  invoker: string
  sourceFunctionName: string
  sourceURL: string
  sourceCharPosition: number
}
interface Frame extends Timed {
  scripts: Script[]
}
const isScript = (one: unknown): one is Script =>
  isRecord(one) &&
  [one.invoker, one.sourceFunctionName, one.sourceURL].every(isString) &&
  [one.sourceCharPosition, one.duration].every(isNumber)
export function watchStalls(): void {
  if (!isNative || typeof PerformanceObserver === 'undefined') return
  if (!PerformanceObserver.supportedEntryTypes.includes('long-animation-frame')) return
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      const { duration, scripts } = entry as PerformanceEntry & { scripts?: unknown }
      if (duration < STALL || !Array.isArray(scripts)) continue
      log('warn', described({ duration, scripts: scripts.filter(isScript) }, waiting()))
    }
  }).observe({ type: 'long-animation-frame', buffered: true })
}
export function described(frame: Frame, waitingOn: string[]): string {
  const ran = [...frame.scripts]
    .sort((a, b) => b.duration - a.duration)
    .slice(0, MOST)
    .map(
      (one) =>
        `${fileOf(one.invoker)} ${one.sourceFunctionName || '-'} ${fileOf(one.sourceURL) || '-'}:${one.sourceCharPosition} ${Math.round(one.duration)} ms`,
    )
  return [
    `stall: the page was blocked ${Math.round(frame.duration)} ms`,
    ran.length ? `ran ${ran.join(', ')}` : 'ran nothing it could name',
    ...(waitingOn.length ? [`waiting on ${waitingOn.join(', ')}`] : []),
  ].join('; ')
}
export function fileOf(said: string): string {
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(said) ? (said.split(/[?#]/)[0]?.split('/').pop() ?? '') : said
}
function waiting(): string[] {
  const now = performance.now()
  return [...asking.values()]
    .sort((a, b) => a.at - b.at)
    .slice(0, MOST)
    .map((one) => `${one.command} ${((now - one.at) / 1000).toFixed(1)} s`)
}
