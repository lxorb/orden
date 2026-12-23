import { mimeOfPath } from '../../platform/src/api'
import { endingOf } from './order'

export type Media = 'picture' | 'sound' | 'film'
const ENDINGS: Record<Media, readonly string[]> = {
  picture: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'bmp', 'ico', 'svg'],
  sound: ['mp3', 'm4a', 'wav', 'ogg', 'oga', 'flac', 'opus'],
  film: ['mp4', 'm4v', 'webm', 'mov'],
}
const KINDS: readonly Media[] = ['picture', 'sound', 'film']
export const MOST_TEXT = 64 * 1024
export const MOST_MEDIA = 48 * 1024 * 1024
export function shownAs(name: string, size: number): Media | 'text' | null {
  const known = KINDS.find((one) => ENDINGS[one].includes(endingOf(name)))
  return !known ? 'text' : size <= MOST_MEDIA ? known : null
}
export function mediaBlob(name: string, read: { bytes: Uint8Array; cut: boolean }): Blob | null {
  const type = mimeOfPath(`file.${endingOf(name)}`) ?? 'video/mp4'
  return read.cut ? null : new Blob([read.bytes.slice().buffer], { type })
}
export function textOf(bytes: Uint8Array): string | null {
  try {
    if (bytes.includes(0)) return null
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes, { stream: bytes.length >= MOST_TEXT })
  } catch {
    return null
  }
}
