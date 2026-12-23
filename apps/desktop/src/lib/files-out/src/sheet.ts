import { type DialogAnswer, EVERYWHERE, type Reach } from '@orden/contracts'
import { mapSources, sourcesOf } from '@orden/markdown/sources'
import { busy } from '../../ui-kit/src/api'
import {
  asked,
  assetPath,
  foldedPath,
  invoke,
  isNative,
  mimeOfPath,
  pageBytes,
  pictureBytes,
  reachedAt,
  toBase64,
} from '../../platform/src/api'
import { type PaperInches, printInFrame, printOnPhone, printsInFrame } from './frame'

interface Placed {
  src: string
  mime: string
  bytes: Uint8Array
}
const contentPolicy = (pictures: string) =>
  [
    "default-src 'none'",
    "script-src 'none'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "style-src * 'unsafe-inline'",
    `img-src * data: blob:${pictures}`,
    `media-src * data: blob:${pictures}`,
    'font-src * data:',
  ].join('; ')
export const CONTENT_POLICY = contentPolicy('')
export const INLINED_POLICY = [
  "default-src 'none'",
  "style-src 'unsafe-inline'",
  'img-src data: blob:',
  'media-src data: blob:',
  'font-src data:',
].join('; ')
export const policyFor = (reach: Reach): string => (reach === EVERYWHERE ? CONTENT_POLICY : INLINED_POLICY)
export const inlinedOnly = (html: string): string =>
  html.replace(/url\(\s*(['"]?)(?!data:|blob:)[^'")]*\1\s*\)/gi, 'url()')
export const SHEET_POLICY = contentPolicy(' asset: http://asset.localhost')
export function localSources(html: string): string[] {
  return sourcesOf(html, (src) => assetPath(src) !== null || !/^(data:|https?:|\/\/)/i.test(src))
}
type Resolve = (src: string) => Promise<string | null>
export const assetWithin =
  (reach: Reach): Resolve =>
  (src) =>
    reachedAt(reach, foldedPath(assetPath(src) ?? src))
export async function inlineImages(given: string, resolve: Resolve): Promise<string> {
  const html = await withKeptPictures(given)
  const sources = localSources(html)
  if (!sources.length) return html
  return swapSources(html, await assetsOf(sources, resolve))
}
export async function assetsOf(sources: readonly string[], resolve: Resolve): Promise<Map<string, string>> {
  const inlined = new Map<string, string>()
  await Promise.all(
    sources.map(async (src) => {
      const path = await resolve(src)
      const data = path === null ? '' : await invoke<string>('read_asset', { path }).catch(() => null)
      if (data !== null) inlined.set(src, data)
    }),
  )
  return inlined
}
export function swapSources(html: string, wanted: ReadonlyMap<string, string>): string {
  if (!wanted.size) return html
  return mapSources(html, (src) => wanted.get(src) ?? null)
}
export async function writtenPdf(html: string | Blob, target: string, page: PaperInches): Promise<boolean | null> {
  try {
    const bytes = await pageBytes(html)
    return await asked(() => invoke('print_pdf', { bytes, output: target, page }).then(() => true))
  } catch {
    return false
  }
}
export function printingInstead(target: string | null, answer: DialogAnswer | undefined): void {
  if (answer) throw new Error('the PDF could not be written to that path')
  if (target !== null) busy.failed('The file could not be written, so it goes to the print dialog')
}
const PLACED = /(<(?:img|audio|video|source)\b[^>]*?\bsrc="|<image\b[^>]*?\bhref=")([^"]*)(")/g
const AWAY = /^(?:data:|blob:|https?:|\/\/)/i
function localOf(html: string): string[] {
  const found = new Set<string>()
  for (const match of html.matchAll(PLACED)) {
    const src = match[2] ?? ''
    if (src && (assetPath(src) !== null || !AWAY.test(src))) found.add(src)
  }
  return [...found]
}
function placed(html: string, wanted: ReadonlyMap<string, string | Blob>): (string | Blob)[] {
  const pieces: (string | Blob)[] = []
  let from = 0
  for (const match of html.matchAll(PLACED)) {
    const src = match[2] ?? ''
    const put = wanted.get(src)
    if (put === undefined) continue
    const at = match.index + (match[1]?.length ?? 0)
    pieces.push(html.slice(from, at), put)
    from = at + src.length
  }
  pieces.push(html.slice(from))
  return pieces
}
export function pageWith(html: string, pictures: readonly Placed[]): Blob {
  const wanted = new Map(pictures.map((one) => [one.src, new Blob([`data:${one.mime};base64,`, toBase64(one.bytes)])]))
  return new Blob(placed(html, wanted), { type: 'text/html' })
}
const swapped = (html: string, links: ReadonlyMap<string, string>): string =>
  html.replace(PLACED, (whole: string, before: string, src: string, after: string) => {
    const link = links.get(src)
    return link === undefined ? whole : `${before}${link}${after}`
  })
const KEPT = /(?:^|\/)i\/[\da-f]{64}(?:\.\w+)?$/i
const kept = (src: string): boolean => src.startsWith('blob:') || KEPT.test(src.replace(/[?#].*$/, ''))
async function dataOf(bytes: Blob): Promise<string> {
  return `data:${bytes.type || 'image/png'};base64,${toBase64(new Uint8Array(await bytes.arrayBuffer()))}`
}
export async function withKeptPictures(html: string): Promise<string> {
  const found = new Set<string>()
  for (const match of html.matchAll(PLACED)) if (match[2] && kept(match[2])) found.add(match[2])
  if (!found.size) return html
  const data = new Map<string, string>()
  await Promise.all(
    [...found].map(async (src) => {
      const bytes = await pictureBytes(src)
      if (bytes) data.set(src, await dataOf(bytes))
    }),
  )
  return swapped(html, data)
}
async function pictureOf(path: string, mime: string): Promise<Blob | null> {
  if (isNative) {
    const bytes = await invoke<ArrayBuffer>('read_file', { path }).catch(() => null)
    return bytes?.byteLength ? new Blob([bytes], { type: mime }) : null
  }
  const data = await invoke<string>('read_asset', { path }).catch(() => null)
  if (!data) return null
  const picture = await fetch(data)
    .then((answer) => answer.blob())
    .catch(() => null)
  return picture?.size ? picture : null
}
async function linked(sources: readonly string[], resolve: Resolve): Promise<Map<string, string>> {
  const links = new Map<string, string>()
  await Promise.all(
    sources.map(async (src) => {
      const path = await resolve(src)
      const picture = path === null ? null : await pictureOf(path, mimeOfPath(src) ?? 'image/png')
      if (path === null || picture) links.set(src, picture ? URL.createObjectURL(picture) : '')
    }),
  )
  return links
}
async function inlined(sources: readonly string[], resolve: Resolve): Promise<Map<string, Blob>> {
  const found = await assetsOf(sources, resolve)
  return new Map([...found].map(([src, data]) => [src, new Blob([data])]))
}
export async function wholeSheet(given: string, resolve: Resolve | undefined): Promise<string | Blob> {
  const html = await withKeptPictures(given)
  const sources = resolve ? localOf(html) : []
  if (!resolve || !sources.length) return html
  return new Blob(placed(html, await inlined(sources, resolve)), { type: 'text/html' })
}
export async function printWithPictures(
  given: string,
  resolve: Resolve | undefined,
  page?: PaperInches,
): Promise<void> {
  const html = await withKeptPictures(given)
  const sources = resolve ? localOf(html) : []
  if (!resolve || !sources.length) {
    await printInFrame(html, page)
    return
  }
  if (!printsInFrame()) {
    await printOnPhone(await wholeSheet(html, resolve), page)
    return
  }
  await printLinked(html, await linked(sources, resolve), page)
}
export async function printPlaced(html: string, pictures: readonly Placed[], page?: PaperInches): Promise<void> {
  if (!printsInFrame()) {
    await printOnPhone(pageWith(html, pictures), page)
    return
  }
  const linkOf = ({ bytes, mime }: Placed) => URL.createObjectURL(new Blob([bytes.slice()], { type: mime }))
  await printLinked(html, new Map(pictures.map((one) => [one.src, linkOf(one)])), page)
}
async function printLinked(html: string, links: ReadonlyMap<string, string>, page?: PaperInches): Promise<void> {
  try {
    await printInFrame(swapped(html, links), page)
  } finally {
    for (const link of links.values()) URL.revokeObjectURL(link)
  }
}
