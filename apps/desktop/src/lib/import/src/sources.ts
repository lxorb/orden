import type { PickedFile } from '@orden/contracts'
import { isHousekeeping } from '@orden/markdown/housekeeping'
import { invoke, quietly, tried } from '../../platform/src/api'
import { tidyPath } from '../../ui-controls/src/api'

export interface Times {
  modified: number
  created?: number
}
export interface Source {
  path: string
  times?: Times
  text: () => Promise<string>
  bytes: () => Promise<Uint8Array>
}
const DEEPEST = 3
const MOST_OF_A_ZIP = 2 ** 31
export const bytesFrom = async (command: string, args: Record<string, unknown>): Promise<Uint8Array> =>
  new Uint8Array(await invoke<ArrayBuffer | number[]>(command, args))
export const sourceOf = (path: string, bytes: Uint8Array): Source =>
  lazily(tidyPath(path), () => Promise.resolve(bytes))
export function pickedFolder(picked: readonly PickedFile[]): string | null {
  let folder: string | null = null
  for (const one of picked) {
    const [first, ...rest] = tidyPath((one.webkitRelativePath ?? '').trim()).split('/')
    if (!first || !rest.length || (folder !== null && first !== folder)) return null
    folder = first
  }
  return folder
}
export function insideFolder(picked: readonly PickedFile[]): PickedFile[] {
  const folder = pickedFolder(picked)
  if (folder === null) return [...picked]
  return picked.map((one) => ({
    name: one.name,
    webkitRelativePath: tidyPath((one.webkitRelativePath ?? '').trim()).slice(folder.length + 1),
    ...(one.lastModified ? { lastModified: one.lastModified } : {}),
    ...(one.size === undefined ? {} : { size: one.size }),
    ...(one.slice ? { slice: one.slice.bind(one) } : {}),
    arrayBuffer: () => one.arrayBuffer(),
  }))
}
export async function sourcesFrom(picked: readonly PickedFile[]): Promise<Source[]> {
  const found: Source[] = []
  const parts = onlyZips(picked.map((one) => tidyPath((one.webkitRelativePath ?? '').trim())))
  for (const one of picked) {
    const inside = (one.webkitRelativePath ?? '').trim()
    const path = tidyPath(inside.length ? inside : one.name)
    const file = lazily(
      path,
      async () => new Uint8Array(await one.arrayBuffer()),
      one.lastModified ? { modified: one.lastModified } : undefined,
    )
    if (inside.length && (!parts || !path.toLowerCase().endsWith('.zip'))) found.push(file)
    else if (!isZip(path, new Uint8Array(await (one.slice?.(0, 4) ?? one).arrayBuffer()))) found.push(file)
    else if ((one.size ?? 0) >= MOST_OF_A_ZIP) throw new Error('That export is too big to read in one go.')
    else for (const source of await expand(file, 0)) found.push(source)
  }
  return found
}
async function expand(file: Source, depth: number): Promise<Source[]> {
  if (depth >= DEEPEST) return [file]
  const bytes = await file.bytes()
  if (!isZip(file.path, bytes)) return [file]
  const { default: JSZip } = await import('jszip')
  const zip = await JSZip.loadAsync(bytes, { decodeFileName: zipName }).catch(quietly)
  if (!zip) return [file]
  const inside: Source[] = []
  const entries: Source[] = []
  zip.forEach((entryPath, entry) => {
    if (entry.dir) return
    entries.push(lazily(tidyPath(entryPath), () => entry.async('uint8array')))
  })
  const parts = onlyZips(entries.map((entry) => entry.path))
  for (const entry of entries) {
    if (parts && entry.path.toLowerCase().endsWith('.zip')) {
      for (const source of await expand(entry, depth + 1)) inside.push(source)
    } else inside.push(entry)
  }
  return inside
}
function onlyZips(paths: readonly string[]): boolean {
  const kept = paths.filter((one) => !isHousekeeping(one))
  return kept.length > 0 && kept.every((one) => one.toLowerCase().endsWith('.zip'))
}
const CP437 =
  'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■\u00a0'
const OEM: Record<string, string> = {
  ja: 'shift_jis',
  zh: 'gbk',
  'zh-tw': 'big5',
  'zh-hk': 'big5',
  'zh-mo': 'big5',
  'zh-hant': 'big5',
  ko: 'euc-kr',
  ru: 'ibm866',
  uk: 'ibm866',
  be: 'ibm866',
  bg: 'ibm866',
  kk: 'ibm866',
  th: 'windows-874',
}
function oemCodePage(): string | null {
  const tag = (typeof navigator === 'undefined' ? '' : navigator.language).toLowerCase()
  const parts = tag.split('-')
  return OEM[parts.slice(0, 2).join('-')] ?? OEM[parts[0] ?? ''] ?? null
}
const decodedAs = (page: string, bytes: Uint8Array): string | null =>
  tried(() => new TextDecoder(page, { fatal: true }).decode(bytes))
function zipName(bytes: Uint8Array | readonly unknown[]): string {
  const said = Uint8Array.from(bytes as ArrayLike<number>)
  for (const page of ['utf-8', oemCodePage()]) {
    if (page === null) continue
    const name = decodedAs(page, said)
    if (name !== null) return name
  }
  return Array.from(said, (one) => (one < 0x80 ? String.fromCharCode(one) : (CP437[one - 0x80] ?? ''))).join('')
}
export function lazily(path: string, bytes: () => Promise<Uint8Array>, times?: Times): Source {
  let words: Promise<string> | null = null
  const text = () =>
    (words ??= bytes()
      .then(decoded)
      .catch((error: unknown) => {
        words = null
        throw error
      }))
  return { path, ...(times ? { times } : {}), text, bytes }
}
const ZIPPED_DOCUMENT = /\.(docx|docm|dotx|xlsx|xlsm|pptx|pptm|odt|ods|odp|odg|epub|pages|numbers|key|vsdx)$/i
function isZip(path: string, bytes: Uint8Array): boolean {
  if (!path.toLowerCase().endsWith('.zip') && ZIPPED_DOCUMENT.test(path)) return false
  return (
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    ((bytes[2] === 0x03 && bytes[3] === 0x04) || (bytes[2] === 0x05 && bytes[3] === 0x06))
  )
}
export function decoded(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes)
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes)
  return decodedAs('utf-8', bytes) ?? new TextDecoder('windows-1252').decode(bytes)
}
