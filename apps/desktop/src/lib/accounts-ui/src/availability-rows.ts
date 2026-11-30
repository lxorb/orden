import type { IconNode } from 'lucide'
import BellOff from 'lucide/dist/esm/icons/bell-off.mjs'
import CircleCheck from 'lucide/dist/esm/icons/circle-check.mjs'
import EyeOff from 'lucide/dist/esm/icons/eye-off.mjs'
import Moon from 'lucide/dist/esm/icons/moon.mjs'
import {
  account,
  AVAILABILITIES,
  AVAILABILITY_INK,
  AVAILABILITY_WORDS,
  type Availability,
  availabilityOf,
  chooseAvailability,
} from '../../accounts/src/api'
import type { MenuItem } from '../../ui-kit/src/api'

export const AVAILABILITY_ICONS: Record<Availability, IconNode> = {
  online: CircleCheck,
  away: Moon,
  dnd: BellOff,
  offline: EyeOff,
}
export function availabilityRows(): MenuItem[] {
  const now = availabilityOf(account.user)
  return AVAILABILITIES.map((one) => ({
    label: AVAILABILITY_WORDS[one],
    icon: AVAILABILITY_ICONS[one],
    dot: AVAILABILITY_INK[one],
    checked: one === now,
    run: () => void chooseAvailability(one).catch(() => undefined),
  }))
}
