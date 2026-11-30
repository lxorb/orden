import {
  account,
  AVAILABILITIES,
  AVAILABILITY_DETAILS,
  AVAILABILITY_INK,
  AVAILABILITY_MARKS,
  AVAILABILITY_WORDS,
  type Availability,
  availabilityOf,
  chooseAvailability,
} from '../../accounts/src/api'
import { DIVIDER, type MenuEntry, type MenuItem } from '../../ui-kit/src/api'

export function availabilityRow(one: Availability): MenuItem {
  const detail = AVAILABILITY_DETAILS[one]
  return {
    label: AVAILABILITY_WORDS[one],
    icon: AVAILABILITY_MARKS[one],
    tint: AVAILABILITY_INK[one],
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
