import type { Source, SourceId } from '@orden/pass/import/index'

export interface SourceMark {
  letters: string
  fill: string
}
export const MARK_INK = '#ffffff'
const MARKS: Record<SourceId, SourceMark> = {
  proton: { letters: 'P', fill: '#6d4aff' },
  bitwarden: { letters: 'B', fill: '#175ddc' },
  onepassword: { letters: '1P', fill: '#0572ec' },
  lastpass: { letters: 'LP', fill: '#d32d27' },
  chrome: { letters: 'C', fill: '#1a73e8' },
  edge: { letters: 'E', fill: '#0c8484' },
  brave: { letters: 'B', fill: '#fb542b' },
  firefox: { letters: 'F', fill: '#ff7139' },
  safari: { letters: 'S', fill: '#1d8cf8' },
  keepass: { letters: 'K', fill: '#2c6db3' },
  keepassxc: { letters: 'KX', fill: '#5a9a2e' },
  dashlane: { letters: 'D', fill: '#0e353d' },
  orden: { letters: 'O', fill: '#5b4be0' },
  csv: { letters: 'CSV', fill: '#5f6b7a' },
}
const PLACES: Record<Exclude<SourceId, 'csv'>, { place: string; format: string }> = {
  proton: { place: 'Settings › Export', format: 'ZIP' },
  bitwarden: { place: 'Tools › Export vault', format: 'JSON' },
  onepassword: { place: 'File › Export', format: '1PUX' },
  lastpass: { place: 'Advanced options › Export', format: 'CSV' },
  chrome: { place: 'Google Password Manager › Settings › Export passwords', format: 'CSV' },
  edge: { place: 'Settings › Passwords › Export passwords', format: 'CSV' },
  brave: { place: 'Password Manager › Settings › Export passwords', format: 'CSV' },
  firefox: { place: 'Passwords › Export passwords', format: 'CSV' },
  safari: { place: 'Passwords › File › Export All Passwords', format: 'CSV' },
  keepass: { place: 'File › Export › KeePass XML (2.x)', format: 'XML' },
  keepassxc: { place: 'Database › Export › CSV File', format: 'CSV' },
  dashlane: { place: 'Settings › Export data', format: 'CSV' },
  orden: { place: 'Pass › Settings › Export', format: 'JSON' },
}
export function markOf(id: SourceId): SourceMark {
  return MARKS[id]
}
export function kindsOf(source: Source): string {
  return source.accept.map((one) => one.replace(/^\./, '')).join(', ')
}
export function stepsOf(source: Source): string {
  if (source.id === 'csv') {
    return 'Export a CSV file whose first row names its columns, such as name, url, username, password and note.'
  }
  const { place, format } = PLACES[source.id]
  return `In ${source.name}, open ${place} and export as ${format}.`
}
