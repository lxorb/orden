import libheif from 'libheif-js/libheif-wasm/libheif.js'
import wasm from 'libheif-js/libheif-wasm/libheif.wasm?url'
import { answering } from '../../asking/src/api'

interface Picture {
  is_primary(): boolean
  get_width(): number
  get_height(): number
  display(into: ImageData, shown: (as: ImageData | null) => void): void
}
interface Decoding {
  HeifDecoder: new () => { decode(bytes: Uint8Array): Picture[] }
}
const load = libheif as unknown as (asked: { locateFile: () => string }) => Promise<Decoding>
const PROFILE_WITHIN = 64 * 1024
function colorSpaceOf(bytes: Uint8Array): PredefinedColorSpace {
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, PROFILE_WITHIN)).replaceAll('\0', '')
  return head.includes('Display P3') ? 'display-p3' : 'srgb'
}
answering(async ({ file }: { file: Blob }) => {
  const [{ HeifDecoder }, buffer] = await Promise.all([load({ locateFile: () => wasm }), file.arrayBuffer()])
  const bytes = new Uint8Array(buffer)
  const pictures = new HeifDecoder().decode(bytes)
  const picture = pictures.find((one) => one.is_primary()) ?? pictures[0]
  if (!picture) return null
  const pixels = new ImageData(picture.get_width(), picture.get_height(), { colorSpace: colorSpaceOf(bytes) })
  const shown = await new Promise((done) => picture.display(pixels, done))
  const sheet = new OffscreenCanvas(pixels.width, pixels.height)
  const drawing = sheet.getContext('2d')
  if (!shown || !drawing) return null
  drawing.putImageData(pixels, 0, 0)
  drawing.globalCompositeOperation = 'destination-over'
  drawing.fillStyle = '#fff'
  drawing.fillRect(0, 0, sheet.width, sheet.height)
  return sheet.convertToBlob({ type: 'image/jpeg', quality: 0.92 })
})
