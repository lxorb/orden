import { onceLoaded, pressLoaded } from '@orden/contracts'
import { account } from '../../accounts/src/api'
import { menu, type MenuEntry } from '../../ui-kit/src/api'

const rows = onceLoaded(() => import('./account-rows'))
export function showAccount(event: MouseEvent, more: MenuEntry[] = [], up = true) {
  const opener = event.currentTarget as HTMLElement
  const box = opener.getBoundingClientRect()
  const at = new MouseEvent('contextmenu', {
    clientX: up ? box.left : box.right,
    clientY: up ? box.top : box.bottom,
  })
  void pressLoaded(rows).then(({ accountRows }) =>
    menu.show('app', at, accountRows(at, more), { title: account.known?.email ?? 'Account', up, opener }),
  )
}
