import type { FileRef } from '@orden/chats'
import { WAVE_BARS } from '@orden/chats/limits'

const GALLERY_MOST = 6
export const PICTURE_TALLEST = 400
export const PICTURE_WIDEST = 480
const DENSEST = 2
export const PREVIEW = { long: DENSEST * PICTURE_WIDEST, short: PICTURE_WIDEST }
function isPicture(file: FileRef): boolean {
  return file.type.startsWith('image/')
}
export function isVideo(file: FileRef): boolean {
  return file.type.startsWith('video/')
}
function isSound(file: FileRef): boolean {
  return file.type.startsWith('audio/')
}
export function sortFiles(files: readonly FileRef[]) {
  return {
    seen: files.filter((one) => isPicture(one) || isVideo(one)),
    heard: files.filter(isSound),
    other: files.filter((one) => !isPicture(one) && !isVideo(one) && !isSound(one)),
  }
}
interface Size {
  width: number
  height: number
}
export function stretched({ width = Infinity }: FileRef, drawn: Size, box: Size, ratio: number): boolean {
  const dense = Math.min(DENSEST, ratio)
  const over = Math.max(box.width * dense - drawn.width, box.height * dense - drawn.height)
  return drawn.width > 0 && drawn.width < width && over > 1
}
export function fitted(file: FileRef, column: number): Size {
  const width = file.width ?? 0
  const height = file.height ?? 0
  const widest = Math.min(column, PICTURE_WIDEST)
  if (width <= 0 || height <= 0) {
    const side = Math.min(widest, 320)
    return { width: side, height: side }
  }
  const scale = Math.min(1, widest / width, PICTURE_TALLEST / height)
  return { width: Math.round(width * scale), height: Math.round(height * scale) }
}
export function galleryWidth(column: number): number {
  return Math.min(column, PICTURE_WIDEST)
}
export function gallery(files: readonly FileRef[]) {
  const shown = files.slice(0, GALLERY_MOST)
  const across = shown.length === 2 || shown.length === 4 ? 2 : 3
  return { across, shown, more: files.length - shown.length }
}
export function barsOf(samples: Float32Array, bars = WAVE_BARS): number[] {
  if (samples.length === 0) return Array.from({ length: bars }, () => 0)
  const out: number[] = []
  const per = samples.length / bars
  for (let bar = 0; bar < bars; bar++) {
    const from = Math.floor(bar * per)
    const to = Math.max(from + 1, Math.floor((bar + 1) * per))
    let sum = 0
    for (let i = from; i < to && i < samples.length; i++) sum += (samples[i] ?? 0) ** 2
    out.push(Math.sqrt(sum / (to - from)))
  }
  const loudest = out.reduce((high, one) => Math.max(high, one), -Infinity)
  return out.map((one) => (loudest > 0 ? Math.round((one / loudest) * 255) : 0))
}
export const VOICE_BARS = 40
const VOICE_STEP = 5
export function barsIn(wide: number): number {
  return wide > 0 ? Math.max(1, Math.min(VOICE_BARS, Math.floor((wide + 2) / 4))) : VOICE_BARS
}
export function coarse(wave: readonly number[], bars = VOICE_BARS): number[] {
  if (wave.length <= bars) return [...wave]
  const out: number[] = []
  for (let bar = 0; bar < bars; bar++) {
    const from = Math.floor((bar * wave.length) / bars)
    const to = Math.max(from + 1, Math.floor(((bar + 1) * wave.length) / bars))
    out.push(Math.max(...wave.slice(from, to)))
  }
  return out
}
export function heardShare(at: number, seconds: number): number {
  return seconds > 0 && Number.isFinite(at) ? Math.min(1, Math.max(0, at / seconds)) : 0
}
export function steppedTo(at: number, seconds: number, key: string): number | null {
  if (key === 'ArrowRight' || key === 'ArrowUp') return Math.min(seconds, at + VOICE_STEP)
  if (key === 'ArrowLeft' || key === 'ArrowDown') return Math.max(0, at - VOICE_STEP)
  if (key === 'Home') return 0
  if (key === 'End') return seconds
  return null
}
export function seekAt(x: number, left: number, width: number): number {
  if (width <= 0) return 0
  return Math.min(1, Math.max(0, (x - left) / width))
}
