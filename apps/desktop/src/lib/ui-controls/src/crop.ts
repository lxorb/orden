import { type Turned, wheelPixels } from '../../ui-kit/src/api'

export interface Point {
  x: number
  y: number
}
export interface PictureSize {
  width: number
  height: number
}
export interface CropBox extends PictureSize {
  left: number
  top: number
}
export interface Grip {
  x: -1 | 0 | 1
  y: -1 | 0 | 1
}
export const MOST_ZOOM = 4
const between = (value: number, least: number, most: number): number => Math.min(most, Math.max(least, value))
export function middleBox(picture: PictureSize, ratio: number): CropBox {
  const width = Math.min(picture.width, picture.height * ratio)
  const height = width / ratio
  return { left: (picture.width - width) / 2, top: (picture.height - height) / 2, width, height }
}
export function movedBox(box: CropBox, by: Point, picture: PictureSize): CropBox {
  return {
    ...box,
    left: between(box.left + by.x, 0, picture.width - box.width),
    top: between(box.top + by.y, 0, picture.height - box.height),
  }
}
function roomAlong(start: number, length: number, grip: -1 | 0 | 1, whole: number): number {
  if (grip === 1) return whole - start
  if (grip === -1) return start + length
  const middle = start + length / 2
  return 2 * Math.min(middle, whole - middle)
}
export function resizedBox(
  box: CropBox,
  grip: Grip,
  by: Point,
  picture: PictureSize,
  { ratio, least }: { ratio: number | null; least: number },
): CropBox {
  const wide = roomAlong(box.left, box.width, grip.x, picture.width)
  const tall = roomAlong(box.top, box.height, grip.y, picture.height)
  let width = grip.x ? between(box.width + grip.x * by.x, least, wide) : box.width
  let height = grip.y ? between(box.height + grip.y * by.y, least, tall) : box.height
  if (ratio !== null) {
    const wanted = Math.max(grip.x ? width : 0, grip.y ? height * ratio : 0)
    width = between(wanted, least * Math.max(1, ratio), Math.min(wide, tall * ratio))
    height = width / ratio
  }
  return {
    left: box.left + ((box.width - width) * (1 - grip.x)) / 2,
    top: box.top + ((box.height - height) * (1 - grip.y)) / 2,
    width,
    height,
  }
}
export const zoomOf = (box: CropBox, picture: PictureSize): number =>
  Math.min(picture.width, picture.height) / box.width
export function zoomedBox(box: CropBox, to: number, at: Point, picture: PictureSize): CropBox {
  const side = Math.min(picture.width, picture.height) / between(to, 1, MOST_ZOOM)
  const grown = { ...box, width: side, height: side }
  return movedBox(grown, { x: at.x * (box.width - side), y: at.y * (box.height - side) }, picture)
}
export function wheeledZoom(zoom: number, turn: Turned): number {
  return zoom * Math.exp(-wheelPixels(turn).y / 400)
}
function gripAlong(at: number, from: number, to: number, reach: number): -1 | 0 | 1 | null {
  const inside = Math.min(reach, (to - from) / 3)
  if (at < from - reach || at > to + reach) return null
  if (at <= from + inside) return -1
  return at >= to - inside ? 1 : 0
}
export function gripAt(at: Point, box: CropBox, reach: number): Grip | null {
  const x = gripAlong(at.x, box.left, box.left + box.width, reach)
  const y = gripAlong(at.y, box.top, box.top + box.height, reach)
  return x === null || y === null ? null : { x, y }
}
