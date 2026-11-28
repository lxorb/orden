import { whileShown } from '../../platform/src/api'
import type { Minute } from './minutes'
import { besideOf } from './minutes-kept'
import { time } from './time.svelte'

const AGAIN = 60_000
export function watchedMinutes(range: () => readonly [number, number]): { list: Minute[] } {
  let shown = $state.raw<{ from: number; to: number; list: Minute[] }>({ from: 0, to: 0, list: [] })
  let asked = 0
  function load() {
    const [from, to] = range()
    const mine = ++asked
    const known = time.minutesKept(from, to)
    if (known) shown = { from, to, list: known }
    void time.minutes(from, to).then((found) => {
      if (mine === asked) shown = { from, to, list: found }
      for (const [a, b] of besideOf(from, to)) if (!time.minutesKept(a, b)) void time.minutes(a, b)
    })
  }
  $effect(() => {
    range()
    load()
  })
  whileShown(AGAIN, load)
  return {
    get list() {
      const [from, to] = range()
      return shown.from === from && shown.to === to ? shown.list : (time.minutesKept(from, to) ?? [])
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
