export type Rule = Readonly<Record<string, 'stays' | 'all' | 'sent' | 'settled' | 'spaceless'>>
type Rules = Readonly<Record<string, Rule>>
const OF_DEVICE = {
  orden: { snapshots: 'spaceless' },
  'orden-overview-faces': {},
  'orden-owed': {},
  'orden-pad': {},
  'orden-pass': {},
  'orden-pictures-owed': {},
  'orden-recordings': {},
  'orden-scans': { notes: 'spaceless' },
  'orden-unwritten': {},
  'orden-wallpaper': {},
} as const satisfies Rules
const OF_ACCOUNT = {
  'orden-index': { notes: 'all' },
  'orden-sync': {
    docs: 'settled',
    entries: 'settled',
    files: 'settled',
    held: 'settled',
    log: 'settled',
    meta: 'settled',
    outbox: 'settled',
    spaces: 'settled',
    web: 'settled',
    written: 'settled',
  },
  'orden-time': { rows: 'sent', meta: 'all', minutes: 'stays' },
  'orden-todos': { items: 'sent', meta: 'all' },
} as const satisfies Rules
export const LOCKED_VERSIONS = {
  folder: '/.orden-locked-history',
  named: 'orden:protected-buried-history',
  crossing: 'orden:protected-crossing',
} as const
export type DatabaseName = keyof typeof OF_DEVICE | keyof typeof OF_ACCOUNT | `${keyof typeof OF_ACCOUNT}:${string}`
export const goesFromDevice = (here: string | null | undefined, left: unknown): boolean =>
  here === null || (here !== undefined && left !== null && left !== here)
export function whatGoes(name: string, here: string | null | undefined, left: unknown): Rule {
  if (here === undefined) return {}
  const [kind = '', ...owner] = name.split(':')
  const stays = owner.length ? owner.join(':') === here : !goesFromDevice(here, left)
  const rules: Rules = owner.length ? OF_ACCOUNT : OF_DEVICE
  return stays ? {} : (rules[kind] ?? {})
}
