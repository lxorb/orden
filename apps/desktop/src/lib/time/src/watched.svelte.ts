import { whileShown, quietly } from '../../platform/src/api'
import type { Minute } from './minutes'
import { besideOf, type MinutesRead } from './minutes-read'
import { time } from './time.svelte'

const AGAIN = 60_000
export function watchedMinutes(range: () => readonly [number, number]): { list: Minute[] } {
  let shown = $state.raw<{ of: MinutesRead; from: number; to: number; list: Minute[] } | null>(null)
  function load() {
    const of = time.minutesRead
    const [from, to] = range()
    void of.read(from, to).then((list) => {
      const [first, last] = range()
      if (first === from && last === to) shown = { of, from, to, list }
      for (const [a, b] of besideOf(from, to)) if (!of.of(a, b)) void of.read(a, b).catch(quietly)
    }, quietly)
  }
  $effect(load)
  whileShown(AGAIN, load)
  return {
    get list() {
      const of = time.minutesRead
      const [from, to] = range()
      return shown?.of === of && shown.from === from && shown.to === to ? shown.list : (of.of(from, to) ?? [])
    },
  }
}
export function ticking(): { now: number } {
  let now = $state(Date.now())
  whileShown(
    () => (time.running.length ? 1000 : 20_000),
    () => (now = Date.now()),
  )
  return {
    get now() {
      return now
    },
  }
}
