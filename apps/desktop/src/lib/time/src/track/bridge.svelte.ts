import {
  answer,
  isNumber,
  isRecord,
  isString,
  method,
  parsed,
  telling,
  whenBack,
  wordSaid,
} from '../../../platform/src/api'
import { tintOf } from '../look'
import type { Activity, Span } from '../records'
import { time } from '../time.svelte'

const MOST = 8
const HEX = /^#[0-9a-f]{6}$/i
const NO_COLOUR = '#808080'
export interface TrackSeen {
  running: { id: string; name: string; color: string; since: number } | null
  activities: { id: string; name: string; color: string }[]
  last: string
}
export type TrackAsk = { do: 'stop'; at: number } | { do: 'start'; id: string; at: number }
export function trackSeen(
  running: Pick<Span, 'activity' | 'start'> | null,
  activities: readonly Pick<Activity, 'id' | 'name' | 'archived'>[],
  lastUsed: string | null,
  colourOf: (id: string) => string,
): TrackSeen {
  const colour = (id: string) => {
    const said = colourOf(id)
    return HEX.test(said) ? said.toLowerCase() : NO_COLOUR
  }
  const live = activities.filter((one) => !one.archived)
  const going = running?.activity ? (activities.find((one) => one.id === running.activity) ?? null) : null
  const first = live.slice(0, MOST)
  const last = live.find((one) => one.id === lastUsed) ?? null
  const listed = last && !first.includes(last) ? [...first.slice(0, MOST - 1), last] : first
  return {
    running:
      going && running ? { id: going.id, name: going.name, color: colour(going.id), since: running.start } : null,
    activities: listed.map((one) => ({ id: one.id, name: one.name, color: colour(one.id) })),
    last: last?.id ?? '',
  }
}
export function trackAsks(json: string): TrackAsk[] {
  const said = parsed(json)
  return (Array.isArray(said) ? said : [])
    .flatMap((one: unknown): TrackAsk[] => {
      if (!isRecord(one) || !isNumber(one.at) || one.at <= 0) return []
      if (one.do === 'stop') return [{ do: 'stop', at: one.at }]
      return one.do === 'start' && isString(one.id) && one.id ? [{ do: 'start', id: one.id, at: one.at }] : []
    })
    .sort((one, other) => one.at - other.at)
}
export function runAsks(
  asks: readonly TrackAsk[],
  timer: { start(id: string, at: number): unknown; stop(at: number): void },
  now = Date.now(),
): void {
  for (const ask of asks) {
    const at = Math.min(ask.at, now)
    if (ask.do === 'stop') timer.stop(at)
    else timer.start(ask.id, at)
  }
}
export function watchTrack(): () => void {
  const tell = telling('trackState')
  const take = method('trackTaken')
  if (!tell || !take) return () => undefined
  const taken = () => {
    if (time.ready) void wordSaid().then((word) => runAsks(trackAsks(take(word)), time))
  }
  answer('__ordenTrack', taken)
  const stopBack = whenBack(taken)
  const stop = $effect.root(() => {
    $effect(() => {
      if (time.ready) taken()
    })
    $effect(() => {
      if (time.ready) tell(trackSeen(time.running[0] ?? null, time.activities, time.lastUsed()?.id ?? null, tintOf))
    })
  })
  return () => {
    answer('__ordenTrack', undefined)
    stopBack()
    stop()
  }
}
