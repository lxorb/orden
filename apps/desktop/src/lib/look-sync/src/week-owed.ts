import { account, AccountOwed, type AccountSettings } from '../../accounts/src/api'
import { chooseWeekStart, type WeekStart, weekStartOf } from '../../week/src/api'

const owed = new AccountOwed('orden:week-start-owed', take, (mine) =>
  chooseWeekStart(weekStartOf(mine.weekStart) ?? null),
)
export const sendWeekStart = (start: WeekStart | null): void => owed.send({ weekStart: start })
export function receiveWeekStart(remote: AccountSettings): void {
  owed.follows()
  if (owed.standing) {
    if (account.me) void owed.settle(account.me)
  } else take(remote)
}
function take(remote: AccountSettings): void {
  const start = weekStartOf(remote.weekStart)
  if (start !== undefined) chooseWeekStart(start)
}
