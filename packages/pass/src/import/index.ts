import { jsonIn } from '../shape'
import { ImportError, recordOf, textOf, type Files } from './build'
import { parseBitwarden } from './bitwarden'
import { parseBrave, parseChrome, parseEdge, parseFirefox, parseKeePassXC, parseSafari } from './browsers'
import { csvHeader } from './csv'
import { parseDashlane } from './dashlane'
import { csvLooksLike, parseCsv } from './generic'
import { parseKeePass } from './keepass'
import { parseLastPass } from './lastpass'
import { parseOnePassword } from './onepassword'
import { parseOrden } from './orden'
import { parseProton } from './proton'
import { COLUMNS, type CsvSource, extensionOf, hasColumns, needsZip, type SourceId } from './sources'
import type { Imported } from './types'

export type { Imported } from './types'
export { SOURCES, needsZip } from './sources'
export type { Source, SourceId } from './sources'
type Parser = (data: string | Files) => Imported
function textOnly(parse: (text: string) => Imported): Parser {
  return (data) => {
    if (typeof data !== 'string') throw new ImportError('This kind of export is not an archive.')
    return parse(data)
  }
}
const PARSERS: Record<SourceId, Parser> = {
  proton: parseProton,
  bitwarden: textOnly(parseBitwarden),
  onepassword: parseOnePassword,
  lastpass: textOnly(parseLastPass),
  chrome: textOnly(parseChrome),
  edge: textOnly(parseEdge),
  brave: textOnly(parseBrave),
  firefox: textOnly(parseFirefox),
  safari: textOnly(parseSafari),
  keepass: textOnly(parseKeePass),
  keepassxc: textOnly(parseKeePassXC),
  dashlane: parseDashlane,
  orden: textOnly(parseOrden),
  csv: textOnly(parseCsv),
}
export function importFile(source: SourceId, name: string, data: Uint8Array | Files): Imported {
  if (data instanceof Uint8Array) {
    if (needsZip(source, name)) throw new ImportError('Open the archive before reading it.')
    return PARSERS[source](textOf(data))
  }
  return PARSERS[source](data)
}
function jsonSource(text: string): SourceId | null {
  const root = recordOf(jsonIn(text))
  const has = (key: string): boolean => key in root
  if (root.format === 'orden-pass' || root.format === 'orden-pass-sealed') return 'orden'
  if (has('vaults') && (has('userId') || has('version'))) return 'proton'
  if (has('encrypted') && (has('items') || has('folders') || has('collections') || has('data'))) {
    return 'bitwarden'
  }
  if (Array.isArray(root.items)) {
    const item = recordOf(root.items[0])
    if ('login' in item || 'type' in item) return 'bitwarden'
  }
  if (has('accounts')) return 'onepassword'
  return null
}
const DASHLANE = ['username username2 password', 'cc_number', 'account_holder', 'place_of_issue']
function csvSource(name: string, header: readonly string[]): SourceId | null {
  const has = (columns: string): boolean => hasColumns(header, columns)
  const told = (Object.keys(COLUMNS) as CsvSource[]).find(
    (id) => has(COLUMNS[id].needs) && COLUMNS[id].toldBy.some(has),
  )
  if (told) return told
  if (DASHLANE.some(has)) return 'dashlane'
  if (has(COLUMNS.chrome.needs) && header.length <= 5) {
    const lower = name.toLowerCase()
    return (['edge', 'brave'] as const).find((one) => lower.includes(one)) ?? 'chrome'
  }
  return csvLooksLike(header) ? 'csv' : null
}
export function guessSource(name: string, text: string): SourceId | null {
  const extension = extensionOf(name)
  const lower = name.toLowerCase()
  if (extension === '.1pux' || extension === '.1pif') return 'onepassword'
  if (extension === '.zip') {
    if (lower.includes('dashlane')) return 'dashlane'
    if (lower.includes('1password')) return 'onepassword'
    return 'proton'
  }
  const start = text.trimStart()
  if (start.includes('***5642bee8-a5ff-11dc-8314-0800200c9a66***')) return 'onepassword'
  if (start.startsWith('<')) return /<KeePassFile[\s>]/.test(start.slice(0, 4096)) ? 'keepass' : null
  if (start.startsWith('-----BEGIN PGP')) return 'proton'
  if (start.startsWith('{') || start.startsWith('[')) return jsonSource(start)
  return csvSource(name, csvHeader(start))
}
