import {
  account,
  AVAILABILITIES,
  AVAILABILITY_DETAILS,
  AVAILABILITY_LOOKS,
  type Availability,
  availabilityOf,
} from '../../accounts/src/api'
import { chooseAvailability } from '../../profiles/src/api'
import { DIVIDER, type MenuEntry, type MenuItem } from '../../ui-kit/src/api'

export function availabilityRow(one: Availability): MenuItem {
  const detail = AVAILABILITY_DETAILS[one]
  return {
    ...AVAILABILITY_LOOKS[one],
    ...(detail ? { detail } : {}),
    run: () => void chooseAvailability(one).catch(() => undefined),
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
