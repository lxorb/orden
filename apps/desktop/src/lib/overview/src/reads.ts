import type { Tab } from '../../documents/src/api'
import { noteBehind, protection } from '../../protect/src/api'
import { TAB_KINDS } from '../../tab-kinds/src/api'

export function readsUp(tab: Tab): boolean {
  const how = TAB_KINDS[tab.kind].preview
  return (how === 'reading' || how === 'picture') && !protection.locked(noteBehind(tab))
}
