import { type DialogAnswer, EVERYWHERE, type Into, type Reach, reachOf } from '@orden/contracts'
import { busy } from '../../ui-kit/src/api'
import {
  asked,
  assetPath,
  fileBytes,
  foldedPath,
  invoke,
  isDesktop,
  isKeptPicture,
  isMobile,
  mimeOfPath,
  pictureBytes,
  printsOut,
  quietly,
  reachedAt,
  toBase64,
} from '../../platform/src/api'
import { type PaperInches, printInFrame, printOnPhone } from './frame'
import { fileNameFor } from './naming'
import { chooseTarget } from './save'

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
export type Resolve = (src: string) => Promise<string | null>
export const assetWithin =
  ({ path, reach }: { path: Into; reach: Reach }): Resolve =>
  (src) =>
    reachedAt(reachOf(path, reach), foldedPath(assetPath(src) ?? src))
const PLACED = /(<(?:img|audio|video|source)\b[^>]*?\bsrc="|<image\b[^>]*?\bhref=")([^"]*)(")/g
const AWAY = /^(?:data:|blob:|https?:|\/\/)/i
const kept = (src: string): boolean => src.startsWith('blob:') || isKeptPicture(src.replace(/[?#].*$/, ''))
const away = (src: string): boolean => assetPath(src) === null && AWAY.test(src)
export type Carried = 'kept' | 'space' | 'all'
const carries = (src: string, carried: Carried): boolean =>
  kept(src) || carried === 'all' || (carried === 'space' && !away(src))
export const carriedBy = (policy: string): Carried => (policy === CONTENT_POLICY ? 'all' : 'space')
export async function readPicture(src: string, resolve: Resolve, carried: Carried): Promise<Blob | null | undefined> {
  if (!carries(src, carried)) return undefined
  const picture = kept(src) || away(src) ? await pictureBytes(src).catch(quietly) : null
  if (picture || away(src)) return picture ?? undefined
  const path = await resolve(src)
  if (path === null) return null
  const bytes = await fileBytes(path).catch(quietly)
  return bytes?.length ? new Blob([bytes.slice()], { type: mimeOfPath(src) ?? '' }) : undefined
}
export interface Sheet {
  html: string
  pictures: ReadonlyMap<string, Blob | null>
  missing: readonly string[]
  page?: PaperInches
}
export async function sheetWith(
  html: string,
  resolve: Resolve,
  carried: Carried = 'space',
  given: ReadonlyMap<string, Blob> = new Map(),
): Promise<Sheet> {
  const wanted = [...new Set([...html.matchAll(PLACED)].map((match) => match[2] ?? ''))].filter(
    (src) => src && !given.has(src) && !/^data:/i.test(src) && carries(src, carried),
  )
  const pictures = new Map<string, Blob | null>(given)
  const missing: string[] = []
  await Promise.all(
    wanted.map(async (src) => {
      const picture = await readPicture(src, resolve, carried)
      if (picture !== undefined) pictures.set(src, picture)
      if (!picture) missing.push(src)
    }),
  )
  return { html, pictures, missing }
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
const MEDIA_TYPE = /^[\w!#$&^.+-]+\/[\w!#$&^.+-]+$/
async function dataOf(picture: Blob): Promise<Blob> {
  const type = picture.type.split(';')[0] ?? ''
  const bytes = new Uint8Array(await picture.arrayBuffer())
  return new Blob([`data:${MEDIA_TYPE.test(type) ? type : 'image/png'};base64,`, toBase64(bytes)])
}
export async function wholeSheet({ html, pictures }: Sheet, type = 'text/html'): Promise<Blob> {
  const data = new Map<string, string | Blob>()
  for (const [src, picture] of pictures) data.set(src, picture ? await dataOf(picture) : '')
  return new Blob(placed(html, data), { type })
}
const TO_A_FILE = /<a(?=\s)[^>]*?\shref="(?!#|\/\/|[a-z][a-z\d+.-]*:)[^"]*"[^>]*>([\s\S]*?)<\/a>/gi
const onPaper = <One extends Sheet>(sheet: One): One => ({ ...sheet, html: sheet.html.replace(TO_A_FILE, '$1') })
export async function printSheet(given: Sheet): Promise<void> {
  const sheet = onPaper(given)
  if (isMobile || printsOut()) {
    await printOnPhone(await wholeSheet(sheet), sheet.page)
    return
  }
  const links = new Map([...sheet.pictures].map(([src, one]) => [src, one ? URL.createObjectURL(one) : '']))
  try {
    await printInFrame(await new Blob(placed(sheet.html, links)).text())
  } finally {
    for (const link of links.values()) URL.revokeObjectURL(link)
  }
}
export async function pdfOut(
  name: string,
  answer: DialogAnswer | undefined,
  made: () => Promise<Required<Sheet>>,
): Promise<string | null> {
  const target = isDesktop ? await chooseTarget(name, 'pdf', 'PDF', answer) : null
  if (isDesktop && !target) return null
  const sheet = onPaper(await made())
  if (target) {
    const bytes = new Uint8Array(await (await wholeSheet(sheet)).arrayBuffer())
    const write = () => invoke('print_pdf', { bytes, output: target, page: sheet.page }).then(() => target)
    const written = await asked(write).catch(quietly)
    if (written !== undefined) return written
  }
  if (answer) throw new Error('the PDF could not be written to that path')
  if (target) busy.failed('The file could not be written, so it goes to the print dialog')
  await printSheet(sheet)
  return fileNameFor(name, 'pdf')
}
