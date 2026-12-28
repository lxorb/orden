import { copyText } from '../../ui-controls/src/api'
import { isDesktop } from '../../platform/src/api'
import { updates, webChannel } from '../../updates/src/api'
import type { Field } from './fields'

const which = (): string =>
  webChannel !== null && __APP_COMMIT__ ? `${__APP_VERSION__} (${__APP_COMMIT__})` : __APP_VERSION__
export function versionSaid(): string {
  const channel = isDesktop ? updates.channel : webChannel
  if (channel === null) return which()
  return `${which()}, ${channel === 'unstable' ? 'Unstable' : 'Stable'}`
}
export function versionField(): Field {
  return {
    kind: 'value',
    label: 'Version',
    hint: 'The version of Orden that is running; press to copy it.',
    words: ['version', 'about', 'build', 'release', 'number', 'installed'],
    get: versionSaid,
    does: 'Copy',
    copies: which(),
    press: () => void copyText(which()),
  }
}
