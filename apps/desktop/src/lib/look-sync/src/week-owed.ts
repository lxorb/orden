import { AccountOwed, type AccountSettings } from '../../accounts/src/api'
import { chooseWeekStart, type WeekStart, weekStartOf } from '../../week/src/api'

const owed = new AccountOwed(
  'orden:week-start-owed',
  ['weekStart'],
  ({ weekStart }) => {
    const start = weekStartOf(weekStart)
    if (start !== undefined) chooseWeekStart(start)
  },
  (mine) => chooseWeekStart(weekStartOf(mine.weekStart) ?? null),
)
export const sendWeekStart = (start: WeekStart | null): void => owed.send({ weekStart: start })
export function receiveWeekStart(remote: AccountSettings): void {
  owed.receive(remote)
}
