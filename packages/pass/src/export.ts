import { base64, randomBytes, unbase64 } from './bytes'
import { openText, seal, stretch, subkey } from './crypto'
import { csvText } from './import/csv'
import { type KdfParams, kdfParamsIn, PASSWORD_KDF } from './kdf'
import { isBase64, jsonIn, recordIn } from './shape'
import type { Envelope, VaultMeta } from './types'

export const EXPORT_FORMAT = 'orden-pass'
const SEALED_FORMAT = 'orden-pass-sealed'
export interface ExportedVault {
  meta: VaultMeta
  items: Envelope[]
}
interface Exported {
  format: typeof EXPORT_FORMAT
  version: 1
  vaults: ExportedVault[]
}
interface SealedExport {
  format: typeof SEALED_FORMAT
  version: 1
  kdf: { salt: string } & KdfParams
  sealed: string
}
const SALT = 16
const EXPORT_INFO = 'orden pass export'
const CSV_COLUMNS = ['name', 'url', 'email', 'username', 'password', 'totp', 'note'] as const
function spreadsheetSafe(cell: string): string {
  return /^[=+\-@\t\r]/.test(cell) ? `'${cell}` : cell
}
export function exportJson(vaults: readonly ExportedVault[]): string {
  const exported: Exported = {
    format: EXPORT_FORMAT,
    version: 1,
    vaults: vaults.map(({ meta, items }) => ({
      meta,
      items: items.map((item) => ({ ...item, attachments: [] })),
    })),
  }
  return JSON.stringify(exported, null, 2)
}
export function exportCsv(items: readonly Envelope[]): string {
  const rows: string[][] = [[...CSV_COLUMNS]]
  for (const { content, trashed } of items) {
    if (content.kind !== 'login' || trashed !== null) continue
    rows.push([
      spreadsheetSafe(content.title),
      spreadsheetSafe(content.websites.map((website) => website.url).join(', ')),
      spreadsheetSafe(content.email),
      spreadsheetSafe(content.username),
      content.password,
      content.totp,
      spreadsheetSafe(content.note),
    ])
  }
  return csvText(rows)
}
async function exportKey(
  passphrase: string,
  salt: Uint8Array<ArrayBuffer>,
  params: KdfParams,
): Promise<Uint8Array<ArrayBuffer>> {
  return await subkey(await stretch(passphrase, salt, params), EXPORT_INFO)
}
export async function sealExport(text: string, passphrase: string, params: KdfParams = PASSWORD_KDF): Promise<string> {
  const salt = randomBytes(SALT)
  const key = await exportKey(passphrase, salt, params)
  const sealed: SealedExport = {
    format: SEALED_FORMAT,
    version: 1,
    kdf: { salt: base64(salt), m: params.m, t: params.t, p: params.p },
    sealed: await seal(key, text, 'export'),
  }
  return JSON.stringify(sealed)
}
function sealedIn(text: string): {
  salt: Uint8Array<ArrayBuffer>
  params: KdfParams
  sealed: string
} {
  const { format, version, kdf, sealed } = recordIn(jsonIn(text)) ?? {}
  if (format !== SEALED_FORMAT || typeof sealed !== 'string') throw new Error('pass: not a sealed export')
  if (version !== 1) throw new Error('pass: a sealed export from a newer Orden')
  const params = kdfParamsIn(kdf)
  const { salt } = recordIn(kdf) ?? {}
  if (params === null || !isBase64(salt, 8)) {
    throw new Error('pass: the sealed export names no usable key stretching')
  }
  return { salt: unbase64(salt), params, sealed }
}
export function isSealedExport(text: string): boolean {
  try {
    sealedIn(text)
    return true
  } catch {
    return false
  }
}
export async function openExport(text: string, passphrase: string): Promise<string> {
  const { salt, params, sealed } = sealedIn(text)
  return await openText(await exportKey(passphrase, salt, params), sealed, 'export')
}
