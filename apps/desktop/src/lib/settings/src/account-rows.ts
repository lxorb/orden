import CircleUser from 'lucide/dist/esm/icons/circle-user.mjs'
import CodeXml from 'lucide/dist/esm/icons/code-xml.mjs'
import Info from 'lucide/dist/esm/icons/info.mjs'
import Keyboard from 'lucide/dist/esm/icons/keyboard.mjs'
import LogIn from 'lucide/dist/esm/icons/log-in.mjs'
import LogOut from 'lucide/dist/esm/icons/log-out.mjs'
import Palette from 'lucide/dist/esm/icons/palette.mjs'
import Scale from 'lucide/dist/esm/icons/scale.mjs'
import Settings from 'lucide/dist/esm/icons/settings.mjs'
import Shield from 'lucide/dist/esm/icons/shield.mjs'
import { onceLoaded, settingsWindow, pressLoaded } from '@orden/contracts'
import { account, AVAILABILITY_LOOKS, availabilityOf } from '../../accounts/src/api'
import { availabilityParts } from '../../status-choice/src/api'
import { openExternal } from '../../platform/src/api'
import { shortcuts } from '../../shortcuts/src/api'
import { DIVIDER, menu, type MenuEntry, viewport } from '../../ui-kit/src/api'
import { SOURCE_URL } from '../../updates/src/api'

const looks = onceLoaded(() => import('../../theme-looks/src/api'))
const LICENCE_URL = `${SOURCE_URL}/blob/main/LICENSE`
function learnMore(): MenuEntry[] {
  return [
    { label: 'Source code', icon: CodeXml, run: () => void openExternal(SOURCE_URL) },
    {
      label: 'Keyboard shortcuts',
      icon: Keyboard,
      disabled: viewport.device === 'phone',
      hint: shortcuts.hint('app.keys'),
      run: () => settingsWindow().show('shortcuts'),
    },
    DIVIDER,
    { label: 'Your privacy choices', icon: Shield, run: () => settingsWindow().show('general') },
    { label: 'Licence', icon: Scale, run: () => void openExternal(LICENCE_URL) },
  ]
}
function availabilityRow(at: MouseEvent): MenuEntry[] {
  if (!account.user || !account.statusShown) return []
  const now = availabilityOf(account.user)
  return [
    {
      ...AVAILABILITY_LOOKS[now],
      more: () => availabilityParts().then((parts) => parts.availabilityRows()),
      run: () =>
        void pressLoaded(availabilityParts).then((parts) =>
          menu.show('app', at, parts.availabilityRows(), { title: 'Status' }),
        ),
    },
    DIVIDER,
  ]
}
export function accountRows(at: MouseEvent, more: MenuEntry[]): MenuEntry[] {
  return [
    ...availabilityRow(at),
    { label: 'Account', icon: CircleUser, run: () => settingsWindow().show('account') },
    {
      label: 'Settings',
      icon: Settings,
      hint: shortcuts.hint('app.settings'),
      run: () => settingsWindow().show(),
    },
    ...(viewport.touch
      ? []
      : [
          {
            label: 'Themes',
            icon: Palette,
            run: () => void pressLoaded(looks).then((one) => one.pickTheme(at)),
          },
        ]),
    ...more,
    {
      label: 'Learn more',
      icon: Info,
      more: () => Promise.resolve(learnMore()),
      run: () => menu.show('app', at, learnMore(), { title: 'Learn more' }),
    },
    ...(account.unreached
      ? []
      : [
          DIVIDER,
          account.user
            ? { label: 'Sign out', icon: LogOut, run: () => void account.leave() }
            : { label: 'Sign in', icon: LogIn, run: () => (account.form.open = true) },
        ]),
  ]
}
