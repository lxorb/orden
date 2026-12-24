import { unawaited } from '@orden/contracts'
import {
  answer,
  isNumber,
  isRecord,
  isString,
  method,
  oneAtATime,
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
async function answered(ask: TrackAsk): Promise<boolean> {
  if (!time.ready) return false
  const at = Math.min(ask.at, Date.now())
  if (time.spans.some((one) => one.source === 'timer' && one.start > at)) return true
  const kept = await time.keeps(() => {
    if (ask.do === 'start') time.start(ask.id, at, `press-${String(ask.at)}`)
    else if (time.current) time.stop(at)
    return true
  })
  return kept === true
}
export function watchTrack(): () => void {
  const tell = telling('trackState')
  const [held, taken] = [method('trackAsked'), method('trackTaken')]
  if (!tell || !held || !taken) return () => undefined
  const answers = oneAtATime(async () => {
    const word = await wordSaid()
    for (const ask of trackAsks(held(word))) {
      if (!(await answered(ask))) return
      taken(word, JSON.stringify(ask))
    }
  })
  const hear = () => unawaited(answers())
  answer('__ordenTrack', hear)
  const stopBack = whenBack(hear)
  const stop = $effect.root(() => {
    $effect(() => {
      if (time.ready) hear()
    })
    $effect(() => {
      if (time.ready) tell(trackSeen(time.current, time.activities, time.lastUsed?.id ?? null, tintOf))
    })
  })
  return () => {
    answer('__ordenTrack', undefined)
    stopBack()
    stop()
  }
}
