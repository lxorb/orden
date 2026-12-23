import { portOf } from '@orden/contracts'
import type { AgentAnswer } from '../../automation/src/api'
import { type Call, done, maybe, onDisk, agentReach, Refused, sharedSource } from '../../agent-verbs/src/api'
import { toBase64 } from '../../platform/src/api'
import { canvasShown, isPlaneCall } from './canvas'
import { noteOf } from './notes'
import { at } from './written'
import { notes } from './docs'

interface Area {
  x: number
  y: number
  width: number
  height: number
}
const LONGEST = 1600
const NOTE_WIDTH = 800
function numberOf(call: Call, key: string): number | null {
  const value = call.args[key]
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}
function spanOf(from: number | null, length: number | null, whole: number): [number, number] {
  const start = from ?? 0
  const end = length === null ? whole : start + length
  const low = Math.max(0, Math.min(whole, start))
  return [low, Math.max(low, Math.min(whole, end)) - low]
}
function areaAsked(call: Call, whole: Area, origin = { x: 0, y: 0 }): Area {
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
async function cut(picture: Blob, whole: Area, area: Area) {
  const image = await createImageBitmap(picture)
  try {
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
    return { png: toBase64(new Uint8Array(await png.arrayBuffer())), width: sheet.width, height: sheet.height }
  } finally {
    image.close()
  }
}
const blobOf = (bytes: Uint8Array) => new Blob([bytes.slice()], { type: 'image/png' })
type Look = 'light' | 'dark' | 'app'
function lookAsked(call: Call): Look {
  const said = maybe(call, 'theme')
  if (said === null) return 'app'
  if (said === 'light' || said === 'dark') return said
  throw new Refused('bad_arguments', 'theme is light or dark')
}
async function planeShot(call: Call): Promise<AgentAnswer> {
  const look = lookAsked(call)
  const shown = await canvasShown(call)
  const open = { name: shown.name, path: shown.path, root: shown.root }
  const { canvasPng, drawingOf, paletteOf, readPalette } = await import('../../plane/src/api')
  const palette = look === 'app' ? readPalette(document.documentElement) : paletteOf(look)
  if (shown.pages) {
    const out = await (await import('../../pages/src/api')).pagesOut()
    const number = Math.round(numberOf(call, 'page') ?? 1)
    const asked = {
      ...out.pagesOutOf({ ...open, text: '' }, agentReach(call)),
      canvas: shown.canvas,
      palette,
      scheme: look,
    }
    const drawn = await out.pagePng(asked, number)
    if (!drawn) throw new Refused('not_found', `there is no page ${number} to see`)
    const whole = { x: 0, y: 0, width: drawn.page.width, height: drawn.page.height }
    return done({ ...(await cut(blobOf(drawn.bytes), whole, areaAsked(call, whole))), page: number }, shown.source)
  }
  const drawn = await canvasPng(
    { ...drawingOf({ ...open, text: '' }, agentReach(call)), canvas: shown.canvas },
    palette,
  )
  if (!drawn) throw new Refused('failed', 'that canvas could not be drawn')
  const whole = { x: 0, y: 0, width: drawn.box.width, height: drawn.box.height }
  const said = areaAsked(call, whole, drawn.box)
  const picture = await cut(drawn.blob, whole, said)
  return done({ ...picture, x: said.x + drawn.box.x, y: said.y + drawn.box.y }, shown.source)
}
async function noteShot(call: Call): Promise<AgentAnswer> {
  const look = lookAsked(call)
  const named = await noteOf(call)
  const read = await notes.readNote(at(named), named.reached, ['text'])
  const path = named.relative ? onDisk(named.place, named.relative) : null
  const pictures = portOf('export.notePicture')
  const note = { source: read.text ?? '', name: named.relative || 'Untitled.md', path }
  const bytes = pictures.ok ? await pictures.value.png(note, NOTE_WIDTH, look, agentReach(call)) : null
  if (!bytes) throw new Refused('failed', 'that note could not be drawn')
  const image = await createImageBitmap(blobOf(bytes))
  const whole = { x: 0, y: 0, width: image.width, height: image.height }
  image.close()
  const picture = await cut(blobOf(bytes), whole, areaAsked(call, whole))
  return done(picture, sharedSource(named.place, named.relative))
}
export async function noteScreenshot(call: Call): Promise<AgentAnswer> {
  if (maybe(call, 'tab') === null && maybe(call, 'path') === null) {
    throw new Refused('bad_arguments', 'name a tab or a path')
  }
  return isPlaneCall(call) ? planeShot(call) : noteShot(call)
}
