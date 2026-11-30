import LogOut from 'lucide/dist/esm/icons/log-out.mjs'
import Settings from 'lucide/dist/esm/icons/settings.mjs'
import { account } from '../../../accounts/src/api'
import { DIVIDER, menu } from '../../../ui-kit/src/api'
import { pass, type PassUi } from '../../../pass-sync/src/api'

export function showPassAccount(event: MouseEvent, ui: PassUi): void {
  const opener = event.currentTarget as HTMLElement
  const box = opener.getBoundingClientRect()
  const at = new MouseEvent('contextmenu', { clientX: box.left, clientY: box.top })
  menu.show(
    at,
    [
      { label: 'Settings', icon: Settings, run: () => void ui.goTo('settings') },
      DIVIDER,
      { label: 'Sign out', icon: LogOut, run: () => void signOut() },
    ],
    { until: pass.opened, title: account.user?.email ?? 'Account', up: true, opener },
  )
}
async function signOut(): Promise<void> {
  pass.lock()
  await account.signOut('asked')
}
