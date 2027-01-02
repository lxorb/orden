import type { FileRef } from '@orden/chats'
import { unawaited } from '@orden/contracts'
import { stemOf } from '@orden/markdown/shown'
import { pictureCleaning } from '../../../accounts/src/api'
import { onePerKey } from '../../../platform/src/api'
import { barsOf, PREVIEW } from './media'

export interface Prepared {
  blob: Blob
  name: string
  type: string
  width?: number
  height?: number
  preview?: Blob
  seconds?: number
  wave?: number[]
}
const WEBP_MOVES = 0x02
const WEBP_SIDE = 16_383
const CANVAS_PIXELS = 4096 * 4096
const PICTURES = new Set(['image/gif', 'image/jpeg', 'image/png', 'image/webp'])
export async function prepared(file: File): Promise<Prepared> {
  if (file.type.startsWith('image/') && file.type !== 'image/svg+xml') {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => null)
    if (bitmap) return picture(file, bitmap)
    if (PICTURES.has(file.type)) return cleaned(file)
  }
  const plain: Prepared = {
    blob: file,
    name: file.name,
    type: file.type || 'application/octet-stream',
  }
  try {
    if (file.type.startsWith('video/')) return { ...plain, ...(await videoFrame(file)) }
    if (file.type.startsWith('audio/')) return { ...plain, ...(await sound(await file.arrayBuffer())) }
  } catch {
    // A file this browser cannot read is still a file: it goes as it is, as a card.
  }
  return plain
}
async function picture(file: File, bitmap: ImageBitmap): Promise<Prepared> {
  try {
    const moving = (await moves(file)) && (await cleaned(file).catch(() => null))
    if (moving) return { ...moving, width: bitmap.width, height: bitmap.height }
    const drawn = await atScale(bitmap, 1).catch(() => atScale(bitmap, scaleToFit(bitmap)))
    const preview = await previewOf(bitmap, bitmap.width, bitmap.height)
    return { ...drawn, name: `${stemOf(file.name)}.webp`, type: 'image/webp', preview }
  } finally {
    bitmap.close()
  }
}
function scaleToFit({ width, height }: ImageBitmap): number {
  return Math.min(1, WEBP_SIDE / Math.max(width, height), Math.sqrt(CANVAS_PIXELS / (width * height)))
}
async function atScale(bitmap: ImageBitmap, scale: number) {
  const width = Math.floor(bitmap.width * scale)
  const height = Math.floor(bitmap.height * scale)
  return { blob: await encoded(bitmap, width, height, 0.92), width, height }
}
async function moves(file: File): Promise<boolean> {
  if (file.type !== 'image/webp') return file.type === 'image/gif'
  const head = new Uint8Array(await file.slice(0, 21).arrayBuffer())
  return String.fromCharCode(...head.subarray(12, 16)) === 'VP8X' && ((head[20] ?? 0) & WEBP_MOVES) !== 0
}
async function cleaned(file: File): Promise<Prepared> {
  const { withoutMetadata } = await pictureCleaning()
  const kept = withoutMetadata(new Uint8Array(await file.arrayBuffer()))
  if (!kept) throw new Error('the picture could not be read')
  return { blob: new Blob([kept.slice()], { type: file.type }), name: file.name, type: file.type }
}
async function encoded(source: CanvasImageSource, width: number, height: number, quality: number): Promise<Blob> {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  canvas.getContext('2d')?.drawImage(source, 0, 0, width, height)
  return webp(canvas, quality)
}
function webp(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('the picture would not encode'))),
      'image/webp',
      quality,
    ),
  )
}
async function previewOf(source: ImageBitmapSource, width: number, height: number): Promise<Blob> {
  const scale = Math.min(1, Math.max(PREVIEW.long / Math.max(width, height), PREVIEW.short / Math.min(width, height)))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(width * scale)
  canvas.height = Math.round(height * scale)
  const size = { resizeWidth: canvas.width, resizeHeight: canvas.height }
  const small = await createImageBitmap(source, { ...size, resizeQuality: 'high' })
  canvas.getContext('bitmaprenderer')?.transferFromImageBitmap(small)
  return webp(canvas, 0.8)
}
const oneByOne = onePerKey()
export const previewAnew =
  ({ width = 0, height = 0 }: FileRef) =>
  (whole: Blob): Promise<Blob> =>
    oneByOne('preview', () => previewOf(whole, width, height)).catch(() => whole)
async function videoFrame(file: File): Promise<Partial<Prepared>> {
  const url = URL.createObjectURL(file)
  try {
    const video = document.createElement('video')
    video.muted = true
    video.preload = 'auto'
    video.src = url
    await new Promise<void>((resolve, reject) => {
      video.onloadeddata = () => resolve()
      video.onerror = () => reject(new Error('the video would not load'))
    })
    const preview = await previewOf(video, video.videoWidth, video.videoHeight)
    return {
      width: video.videoWidth,
      height: video.videoHeight,
      preview,
      ...(Number.isFinite(video.duration) ? { seconds: video.duration } : {}),
    }
  } finally {
    URL.revokeObjectURL(url)
  }
}
export async function sound(bytes: ArrayBuffer): Promise<Partial<Prepared>> {
  const context = new AudioContext()
  try {
    const decoded = await context.decodeAudioData(bytes.slice(0))
    return { seconds: decoded.duration, wave: barsOf(decoded.getChannelData(0)) }
  } finally {
    unawaited(context.close())
  }
}
