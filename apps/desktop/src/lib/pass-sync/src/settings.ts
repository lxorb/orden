import { oneOf, recordIn, type Fields } from '@orden/pass/shape'

const LOCK_WAYS = ['password', 'pin', 'device'] as const
export type LockWay = (typeof LOCK_WAYS)[number]
export const RELOCK_AFTER = [1, 2, 5, 10, 60, 0] as const
export type RelockAfter = (typeof RELOCK_AFTER)[number]
export const CLIPBOARD_CLEAR = [15, 60, 120, 0] as const
export type ClipboardClear = (typeof CLIPBOARD_CLEAR)[number]
export const PAUSES = ['autofill', 'totp', 'suggest', 'save', 'autoLogin'] as const
export type Pause = (typeof PAUSES)[number]
type Paused = Record<Pause, boolean>
export interface PassSettings {
  lock: LockWay
  relockAfter: RelockAfter
  clipboardClear: ClipboardClear
  autofill: boolean
  autofillTotp: boolean
  autosave: boolean
  suggest: boolean
  autoLogin: boolean
  copyTotpAfterFill: boolean
  showUsernameField: boolean
  defaultVault: string | null
  checkBreaches: boolean
  paused: Record<string, Paused>
}
export const SETTINGS_KEY = 'orden:pass-settings'
const DEFAULT_SETTINGS: PassSettings = {
  lock: 'password',
  relockAfter: 10,
  clipboardClear: 60,
  autofill: true,
  autofillTotp: true,
  autosave: true,
  suggest: true,
  autoLogin: false,
  copyTotpAfterFill: false,
  showUsernameField: false,
  defaultVault: null,
  checkBreaches: false,
  paused: {},
}
const allPaused = (on: boolean) => Object.fromEntries(PAUSES.map((one) => [one, on])) as Paused
export function pausedOn(
  paused: PassSettings['paused'],
  site: string,
  change: Partial<Paused> = allPaused(true),
): PassSettings['paused'] {
  return { ...paused, [site]: { ...allPaused(false), ...paused[site], ...change } }
}
function pausedSitesIn(value: unknown): Record<string, Paused> {
  const sites = Object.entries(recordIn(value) ?? {}).map(([site, given]) => {
    const kept = recordIn(given) ?? {}
    return [site, Object.fromEntries(PAUSES.map((one) => [one, kept[one] === true])) as Paused] as const
  })
  return Object.fromEntries(sites.filter(([, paused]) => PAUSES.some((one) => paused[one])))
}
function flagsIn(value: Fields): Partial<PassSettings> {
  const flags = Object.entries(DEFAULT_SETTINGS).filter(([, standard]) => typeof standard === 'boolean')
  const given = flags.map(([name]) => [name, value[name]] as const)
  return Object.fromEntries(given.filter(([, one]) => typeof one === 'boolean'))
}
export function settingsIn(saved: unknown): PassSettings {
  const value = recordIn(saved) ?? {}
  return {
    ...DEFAULT_SETTINGS,
    ...flagsIn(value),
    lock: oneOf(LOCK_WAYS, value.lock, DEFAULT_SETTINGS.lock),
    relockAfter: oneOf(RELOCK_AFTER, value.relockAfter, DEFAULT_SETTINGS.relockAfter),
    clipboardClear: oneOf(CLIPBOARD_CLEAR, value.clipboardClear, DEFAULT_SETTINGS.clipboardClear),
    defaultVault: typeof value.defaultVault === 'string' ? value.defaultVault : null,
    paused: pausedSitesIn(value.paused),
  }
}
