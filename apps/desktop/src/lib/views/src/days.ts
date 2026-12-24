import { pad } from '@orden/markdown/days'
import { clockOf, dayOf } from '../../platform/src/api'

export function nowHere(): string {
  const now = new Date()
  return `${dayOf(now)}T${clockOf(now)}:${pad(now.getSeconds())}`
}
export function clockHere(): { today: string; time: string } {
  const now = new Date()
  return { today: dayOf(now), time: clockOf(now) }
}
