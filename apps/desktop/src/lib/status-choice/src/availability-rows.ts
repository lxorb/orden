import { sayNotice } from '@orden/contracts'
import {
  account,
  AVAILABILITIES,
  AVAILABILITY_DETAILS,
  AVAILABILITY_LOOKS,
  type Availability,
  availabilityOf,
} from '../../accounts/src/api'
import { chooseAvailability } from '../../profiles/src/api'
import { DIVIDER, type MenuEntry, type MenuItem, message } from '../../ui-kit/src/api'

export function choose(one: Availability): void {
  void chooseAvailability(one).catch((error: unknown) => sayNotice(message(error, 'That could not be saved.')))
}
export function availabilityRow(one: Availability): MenuItem {
  const detail = AVAILABILITY_DETAILS[one]
  return {
    ...AVAILABILITY_LOOKS[one],
    ...(detail ? { detail } : {}),
    run: () => choose(one),
  }
}
export function availabilityRows(): MenuEntry[] {
  const now = availabilityOf(account.user)
  return [
    { ...availabilityRow(now), apart: true },
    DIVIDER,
    ...AVAILABILITIES.filter((one) => one !== now).map(availabilityRow),
  ]
}
