import { account } from '../../accounts/src/api'
import { isNative } from '../../platform/src/api'
import { joining } from '../../sharing/src/api'
import { workspace } from '../../workspace/src/api'
import { gate } from './gate.svelte'

const makes = () => !account.signedIn && !workspace.tabs.length
export function firstStart(): void {
  if (!workspace.restored) return
  const { length } = workspace.spaces
  const owed = isNative && gate.owed
  if (account.restoring && (!length || owed)) return
  const invited = joining.invitation !== null || joining.step !== null
  if (isNative && !invited && (length ? owed : makes())) {
    void import('./first-space.svelte').then(({ firstSpace }) => firstSpace.start())
  } else if (!gate.showing) gate.letGo()
}
