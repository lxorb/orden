import { whenLoaded } from '@orden/contracts'
import { chooseWeekStart, type WeekStart } from '../../week/src/api'

export const weekOwed = () => import('./week-owed')
export function setWeekStart(start: WeekStart | null): void {
  chooseWeekStart(start)
  whenLoaded(weekOwed, (one) => one.sendWeekStart(start))
}
