const LIST = [
  { id: 'proton', name: 'Proton Pass', accept: ['.zip', '.json', '.csv'] },
  { id: 'bitwarden', name: 'Bitwarden', accept: ['.json', '.csv'] },
  { id: 'onepassword', name: '1Password', accept: ['.1pux', '.1pif', '.csv'] },
  { id: 'lastpass', name: 'LastPass', accept: ['.csv'] },
  { id: 'chrome', name: 'Chrome', accept: ['.csv'] },
  { id: 'edge', name: 'Edge', accept: ['.csv'] },
  { id: 'brave', name: 'Brave', accept: ['.csv'] },
  { id: 'firefox', name: 'Firefox', accept: ['.csv'] },
  { id: 'safari', name: 'Safari and Apple Passwords', accept: ['.csv'] },
  { id: 'keepass', name: 'KeePass', accept: ['.xml'] },
  { id: 'keepassxc', name: 'KeePassXC', accept: ['.csv'] },
  { id: 'dashlane', name: 'Dashlane', accept: ['.csv', '.zip'] },
  { id: 'orden', name: 'Orden Pass', accept: ['.json'] },
  { id: 'csv', name: 'Another app (CSV)', accept: ['.csv'] },
] as const
export type SourceId = (typeof LIST)[number]['id']
export interface Source {
  id: SourceId
  name: string
  accept: readonly string[]
}
export const SOURCES: readonly Source[] = LIST
export function extensionOf(fileName: string): string {
  const dot = fileName.lastIndexOf('.')
  return dot < 0 ? '' : fileName.slice(dot).toLowerCase()
}
const ZIPPED: Partial<Record<SourceId, readonly string[]>> = {
  proton: ['.zip'],
  onepassword: ['.1pux'],
  dashlane: ['.zip'],
}
export function needsZip(source: SourceId, fileName: string): boolean {
  return ZIPPED[source]?.includes(extensionOf(fileName)) ?? false
}
export type CsvSource = Exclude<SourceId, 'keepass' | 'dashlane' | 'orden' | 'csv'>
const BROWSER = { needs: 'name url username password', toldBy: [] }
export const COLUMNS: Record<CsvSource, { needs: string; toldBy: readonly string[] }> = {
  bitwarden: { needs: 'login_password', toldBy: ['folder favorite type name login_uri'] },
  lastpass: { needs: 'url password extra', toldBy: ['username name grouping'] },
  firefox: { needs: 'url username password', toldBy: ['httprealm'] },
  keepassxc: { needs: 'group title password', toldBy: ['username url notes'] },
  proton: { needs: 'name password', toldBy: ['type url email username vault'] },
  onepassword: { needs: 'password', toldBy: ['otpauth archived', 'otpauth favorite', 'otpauth tags'] },
  safari: { needs: 'title password', toldBy: ['url username otpauth'] },
  chrome: BROWSER,
  edge: BROWSER,
  brave: BROWSER,
}
export function hasColumns(header: readonly string[], columns: string): boolean {
  const names = header.map((one) => one.toLowerCase())
  return columns.split(' ').every((one) => names.includes(one))
}
