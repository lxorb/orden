import type { Arrived, SharedItem } from '@orden/contracts'
import { drawable, isNumber,isPicturePath, isRecord, isString, parsed } from '../../platform/src/api'

export function arrivedFrom(json: string): Arrived | null {
  const held = parsed(json)
  if (!isRecord(held)) return null
  const words = (value: unknown) => (isString(value) ? value : '')
  const items = (Array.isArray(held.items) ? held.items : []).filter(isRecord).flatMap((one): SharedItem[] => {
    const text = isString(one.text) ? one.text : null
    const size = isNumber(one.size) ? one.size : 0
    return text === null && size <= 0 ? [] : [{ name: words(one.name), mime: words(one.mime), size, text }]
  })
  if (!items.length) return null
  return { action: words(held.action), subject: words(held.subject), items }
}
export function isPicture(item: SharedItem): boolean {
  if (item.text !== null) return false
  return item.mime.startsWith('image/') || isPicturePath(item.name)
}
const NOTES = /\.(md|markdown|mdown|mkd|txt|text)$/i
export function isNote(item: SharedItem): boolean {
  if (item.text !== null) return false
  return item.mime.includes('markdown') || NOTES.test(item.name)
}
const MOST_LINES = 3
const MOST_LETTERS = 240
export function linesOf(arrived: Arrived): string {
  const lines = arrived.items
    .flatMap((one) => (one.text === null ? [] : one.text.split(/\r?\n/)))
    .map((one) => one.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .slice(0, MOST_LINES)
    .join('\n')
  return lines.length > MOST_LETTERS ? `${lines.slice(0, MOST_LETTERS)}…` : lines
}
export function countOf(arrived: Arrived): string {
  const pictures = arrived.items.filter(isPicture).length
  const files = arrived.items.filter((one) => one.text === null).length - pictures
  const words = arrived.items.length - pictures - files
  return Object.entries({ text: words, picture: pictures, file: files })
    .filter(([, many]) => many > 0)
    .map(([one, many]) => `${String(many)} ${one}${many === 1 ? '' : 's'}`)
    .join(', ')
}
export async function pictureUrl(arrived: Arrived, bytes: ReadonlyMap<number, Uint8Array>): Promise<string | null> {
  const at = arrived.items.findIndex(isPicture)
  const [held, item] = [bytes.get(at), arrived.items[at]]
  if (!held?.length || !item || typeof URL.createObjectURL !== 'function') return null
  return URL.createObjectURL(await drawable(new Blob([new Uint8Array(held)], { type: item.mime || 'image/png' })))
}
