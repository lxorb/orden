import type { Arrived, SharedItem } from '@orden/contracts'
import { isPicturePath } from '../../platform/src/api'

export function arrivedFrom(json: string): Arrived | null {
  if (!json) return null
  let parsed: unknown
  try {
    parsed = JSON.parse(json)
  } catch {
    return null
  }
  if (typeof parsed !== 'object' || parsed === null) return null
  const held = parsed as Record<string, unknown>
  const listed = Array.isArray(held.items) ? held.items : []
  const items: SharedItem[] = []
  for (const one of listed) {
    if (typeof one !== 'object' || one === null) continue
    const item = one as Record<string, unknown>
    const text = typeof item.text === 'string' ? item.text : null
    const size = typeof item.size === 'number' && Number.isFinite(item.size) ? item.size : 0
    if (text === null && size <= 0) continue
    items.push({
      name: typeof item.name === 'string' ? item.name : '',
      mime: typeof item.mime === 'string' ? item.mime : '',
      size,
      text,
    })
  }
  if (!items.length) return null
  return {
    action: typeof held.action === 'string' ? held.action : '',
    subject: typeof held.subject === 'string' ? held.subject : '',
    items,
  }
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
export interface SharePreview {
  readonly lines: string
  readonly count: number
  readonly picture: number | null
  readonly files: number
}
const MOST_LINES = 3
const MOST_LETTERS = 240
export function previewOf(arrived: Arrived): SharePreview {
  const lines = arrived.items
    .flatMap((one) => (one.text === null ? [] : one.text.split(/\r?\n/)))
    .map((one) => one.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .slice(0, MOST_LINES)
    .join('\n')
  const picture = arrived.items.findIndex(isPicture)
  return {
    lines: lines.length > MOST_LETTERS ? `${lines.slice(0, MOST_LETTERS)}…` : lines,
    count: arrived.items.length,
    picture: picture < 0 ? null : picture,
    files: arrived.items.filter((one) => one.text === null).length,
  }
}
export function countOf(arrived: Arrived): string {
  const pictures = arrived.items.filter(isPicture).length
  const files = arrived.items.filter((one) => one.text === null).length - pictures
  const words = arrived.items.length - pictures - files
  return [
    [words, 'text', 'texts'],
    [pictures, 'picture', 'pictures'],
    [files, 'file', 'files'],
  ]
    .filter(([many]) => (many as number) > 0)
    .map(([many, one, more]) => `${many as number} ${many === 1 ? (one as string) : (more as string)}`)
    .join(', ')
}
export function pictureUrl(arrived: Arrived, bytes: ReadonlyMap<number, Uint8Array>): string | null {
  const at = previewOf(arrived).picture
  const held = at === null ? undefined : bytes.get(at)
  const item = at === null ? undefined : arrived.items[at]
  if (!held?.length || !item || typeof URL.createObjectURL !== 'function') return null
  return URL.createObjectURL(new Blob([new Uint8Array(held)], { type: item.mime || 'image/png' }))
}
