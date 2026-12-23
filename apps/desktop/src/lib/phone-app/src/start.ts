import { unawaited } from '@orden/contracts'
import { type Component, mount } from 'svelte'
import { account } from '../../accounts/src/api'
import { startup } from '../../launch/src/api'
import { followAccountLook } from '../../look-sync/src/api'
import { handOutDownloads, markPainted } from '../../platform/src/api'
import { theme } from '../../theme/src/api'
import { viewport } from '../../ui-kit/src/api'

export async function startPhoneApp<Props extends Record<string, unknown>>(
  load: () => Promise<readonly [Component<Props>, Props]>,
): Promise<void> {
  viewport.start()
  handOutDownloads()
  theme.init()
  unawaited(followAccountLook())
  unawaited(account.restore())
  const target = document.getElementById('app')
  if (!target) throw new Error('the page has no #app to mount into')
  const [app, props] = await load()
  mount(app, { target, props })
  markPainted('shell painted')
  unawaited(startup.shown())
}
