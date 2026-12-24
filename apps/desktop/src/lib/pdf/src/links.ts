import { boxOf, toViewport, type Transform } from './highlights'
import { isNumber, isRecord, isString, quietly } from '../../platform/src/api'

export interface PaperLink {
  left: number
  top: number
  width: number
  height: number
  url: string | null
  paper: number | null
}
export interface Pointing {
  rect: readonly [number, number, number, number]
  url: string | null
  dest: unknown
}
export interface Destinations {
  getDestination(name: string): Promise<unknown>
  getPageIndex(ref: never): Promise<number>
}
export function pointingIn(annotations: readonly unknown[]): Pointing[] {
  return annotations.flatMap((one) => {
    if (!isRecord(one) || one.subtype !== 'Link' || one.hidden === true || !Array.isArray(one.rect)) return []
    const [x0, y0, x1, y1] = one.rect as unknown[]
    if (!isNumber(x0) || !isNumber(y0) || !isNumber(x1) || !isNumber(y1)) return []
    const url = isString(one.url) && one.url ? one.url : null
    const dest = one.dest ?? null
    if (!url && dest === null) return []
    return [{ rect: [x0, y0, x1, y1] as const, url, dest }]
  })
}
export function placed(
  pointing: Pointing,
  view: { transform: Transform; width: number; height: number },
): Omit<PaperLink, 'paper'> | null {
  if (!view.width || !view.height) return null
  const [x0, y0, x1, y1] = pointing.rect
  const box = boxOf([x0, y0, x1, y0, x0, y1, x1, y1], toViewport(view.transform))
  if (box.width <= 0 || box.height <= 0) return null
  return {
    left: box.left / view.width,
    top: box.top / view.height,
    width: box.width / view.width,
    height: box.height / view.height,
    url: pointing.url,
  }
}
export async function paperOfDest(doc: Destinations, dest: unknown): Promise<number | null> {
  const explicit = isString(dest) ? await doc.getDestination(dest).catch(quietly) : dest
  if (!Array.isArray(explicit)) return null
  const target: unknown = explicit[0]
  if (isNumber(target)) return Math.floor(target) + 1
  if (!isRecord(target)) return null
  const index = await doc.getPageIndex(target as never).catch(quietly)
  return index === undefined ? null : index + 1
}
