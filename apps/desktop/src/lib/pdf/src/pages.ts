export const PDF_TO_CSS = 96 / 72
let offscreen: boolean | undefined
export function sheetOf(width: number, height: number): HTMLCanvasElement | OffscreenCanvas | null {
  offscreen ??= typeof OffscreenCanvas === 'function' && !!new OffscreenCanvas(1, 1).getContext('2d')
  if (offscreen) return new OffscreenCanvas(width, height)
  if (typeof document === 'undefined') return null
  const sheet = document.createElement('canvas')
  sheet.width = width
  sheet.height = height
  return sheet
}
export function sheetFor(
  at: { width: number; height: number },
  most: number,
  ratio: number,
): { width: number; height: number; drawn: { transform?: number[] } } {
  const room = Math.sqrt(most / (at.width * at.height))
  const density = Math.min(ratio, Math.max(1, room))
  return {
    width: Math.floor(at.width * density),
    height: Math.floor(at.height * density),
    drawn: density === 1 ? {} : { transform: [density, 0, 0, density, 0, 0] },
  }
}
