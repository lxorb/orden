import { createSubscriber } from 'svelte/reactivity'
import { atMoment } from '../../../platform/src/api'
import { eachMinute } from '../../../ui-controls/src/api'

export function thisMinute(): number {
  eachMinute()
  return Date.now()
}
export function hasPassed(at: number): boolean {
  const passed = Date.now() >= at
  if (!passed) createSubscriber((update) => atMoment(at, update))()
  return passed
}
