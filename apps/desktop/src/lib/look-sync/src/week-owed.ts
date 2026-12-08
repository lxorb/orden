import { account, AccountOwed, type AccountSettings } from '../../accounts/src/api'
import { chooseWeekStart, type WeekStart, weekStartOf } from '../../week/src/api'

const owed = new AccountOwed('orden:week-start-owed', undefined, (mine) =>
  chooseWeekStart(weekStartOf(mine.weekStart) ?? null),
)
export const sendWeekStart = (start: WeekStart | null): void => owed.send({ weekStart: start })
export function receiveWeekStart(remote: AccountSettings): void {
  owed.follows()
  const start = weekStartOf(remote.weekStart)
  const token = account.accountToken
  if (owed.standing) {
    if (token) void owed.settle(token)
  } else if (start !== undefined) chooseWeekStart(start)
}
