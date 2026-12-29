import { portOf } from '@orden/contracts'
import { isImageTarget } from '@orden/markdown/links'
import { type Call, done, maybe, onDisk, placeOf, sharedSource } from '../../agent-verbs/src/api'
import { agentReach, bytesAt, judged, readable, Refused } from '../../reader-verbs/src/api'
import { toBase64 } from '../../platform/src/api'
import { picturesFound } from '../../workspace/src/api'
import { numberOf } from './canvas-ops'
import { canvasShown, isPlaneCall } from './canvas'
import { pictureLoaded, undrawn } from './file-shown'
import { noteOf } from './notes'
import type { Box } from '../../plane/src/api'
import { at } from './written'
import { notes } from './docs'

type Size = Pick<Box, 'width' | 'height'>
const LONGEST = 1600
const NOTE_WIDTH = 800
function spanOf(from: number | null, length: number | null, whole: number): [number, number] {
  const start = from ?? 0
  const end = length === null ? whole : start + length
  const low = Math.max(0, Math.min(whole, start))
  return [low, Math.max(low, Math.min(whole, end)) - low]
}
function areaAsked(call: Call, whole: Size, origin: { x: number; y: number }): Box {
  const said = call.args.area
  if (said !== undefined && said !== null) {
    const fine = Array.isArray(said) && said.length === 4 && said.every((one) => Number.isFinite(one))
    if (!fine) throw new Refused('bad_arguments', 'area is [x, y, width, height]')
  }
  const [left, top, wide, high] = (Array.isArray(said) ? said : []) as (number | undefined)[]
  const [x, width] = spanOf(left === undefined ? null : left - origin.x, wide ?? null, whole.width)
  const [y, height] = spanOf(top === undefined ? null : top - origin.y, high ?? null, whole.height)
  if (width < 1 || height < 1) throw new Refused('bad_arguments', 'that area lies outside what there is to see')
  return { x, y, width, height }
}
const blobOf = (bytes: Uint8Array) => new Blob([bytes.slice()], { type: 'image/png' })
async function cut(call: Call, from: Blob | HTMLImageElement, size?: Size, origin = { x: 0, y: 0 }) {
  const image = await createImageBitmap(from)
  try {
    const whole = size ?? image
    const area = areaAsked(call, whole, origin)
    const density = image.width / whole.width
    const by = Math.min(1, LONGEST / Math.max(area.width, area.height))
    const sheet = document.createElement('canvas')
    sheet.width = Math.max(1, Math.round(area.width * by))
    sheet.height = Math.max(1, Math.round(area.height * by))
    const drawing = sheet.getContext('2d')
    if (!drawing) throw new Refused('failed', 'nothing could be drawn')
    drawing.drawImage(
      image,
      area.x * density,
      area.y * density,
      area.width * density,
      area.height * density,
      0,
      0,
      sheet.width,
      sheet.height,
    )
    const png = await new Promise<Blob | null>((resolve) => sheet.toBlob(resolve, 'image/png'))
    if (!png) throw new Refused('failed', 'nothing could be drawn')
    const picture = { png: toBase64(new Uint8Array(await png.arrayBuffer())), width: sheet.width, height: sheet.height }
    return { picture, area }
  } finally {
    image.close()
  }
}
type Look = 'light' | 'dark' | 'app'
function lookAsked(call: Call): Look {
  const said = maybe(call, 'theme')
  if (said === null) return 'app'
  if (said === 'light' || said === 'dark') return said
  throw new Refused('bad_arguments', 'theme is light or dark')
}
async function planeShot(call: Call) {
  const look = lookAsked(call)
  const shown = await canvasShown(call)
  const open = { name: shown.name, path: shown.path, root: shown.root }
  const { canvasPng, drawingOf, paletteOf, readPalette } = await import('../../plane/src/api')
  const palette = look === 'app' ? readPalette(document.documentElement) : paletteOf(look)
  if (shown.pages) {
    const out = await (await import('../../pages/src/api')).pagesOut()
    const number = Math.round(numberOf(call.args, 'page') ?? 1)
    const asked = {
      ...out.pagesOutOf({ ...open, text: '' }, agentReach(call)),
      canvas: shown.canvas,
      palette,
      scheme: look,
    }
    const drawn = await out.pagePng(asked, number)
    if (!drawn) throw new Refused('not_found', `there is no page ${number} to see`)
    const { picture } = await cut(call, blobOf(drawn.bytes), drawn.page)
    return done({ ...picture, page: number }, shown.source)
  }
  const drawn = await canvasPng(
    { ...drawingOf({ ...open, text: '' }, agentReach(call)), canvas: shown.canvas },
    palette,
  )
  if (!drawn) throw new Refused('failed', 'that canvas could not be drawn')
  const { box } = drawn
  const { picture, area } = await cut(call, drawn.blob, box, box)
  return done({ ...picture, x: area.x + box.x, y: area.y + box.y }, shown.source)
}
async function noteShot(call: Call) {
  const look = lookAsked(call)
  const named = await noteOf(call)
  const read = await notes.readNote(at(named), named.reached, ['text'])
  const path = onDisk(named.place, named.relative || 'Untitled')
  const pictures = portOf('export.notePicture')
  const note = { source: read.text ?? '', name: named.relative || 'Untitled.md', path }
  const bytes = pictures.ok ? await pictures.value.png(note, NOTE_WIDTH, look, agentReach(call)) : null
  if (!bytes) throw new Refused('failed', 'that note could not be drawn')
  const { picture } = await cut(call, blobOf(bytes))
  return done(picture, sharedSource(named.place, named.relative))
}
async function pictureShot(call: Call, path: string) {
  const place = placeOf(call)
  const relative = judged(place, path)
  const bytes = await bytesAt(await readable(call, onDisk(place, relative), relative))
  const { pictureFile } = await picturesFound()
  const file = await pictureFile(bytes, relative)
  if (typeof file === 'string') throw new Refused('failed', file)
  const { picture } = await cut(call, await pictureLoaded(file, relative)).catch((why: unknown) => {
    throw why instanceof Refused ? why : undrawn(relative)
  })
  return done(picture, sharedSource(place, relative))
}
export async function noteScreenshot(call: Call) {
  const path = maybe(call, 'path')
  if (maybe(call, 'tab') === null) {
    if (path === null) throw new Refused('bad_arguments', 'name a tab or a path')
    if (isImageTarget(path)) return pictureShot(call, path)
  }
  return isPlaneCall(call) ? planeShot(call) : noteShot(call)
}
