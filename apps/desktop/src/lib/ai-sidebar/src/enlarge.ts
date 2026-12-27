import { onceLoaded, pressLoaded } from '@orden/contracts'

const lightbox = onceLoaded(() => import('@orden/editor/lightbox'))
export const pictureSrc = (picture: { mime: string; data: string }) => `data:${picture.mime};base64,${picture.data}`
export function enlarge(src: string, alt = '', back: { focus: () => void } | null = null): Promise<void> {
  return pressLoaded(lightbox).then((one) => one.openLightbox(src, alt, back))
}
export function enlargedFrom(target: EventTarget | null): boolean {
  const picture = target instanceof Element ? target.closest('img') : null
  if (!(picture instanceof HTMLImageElement) || !picture.src) return false
  void enlarge(picture.currentSrc || picture.src, picture.alt)
  return true
}
