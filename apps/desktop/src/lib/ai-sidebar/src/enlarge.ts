import { showLarge } from '@orden/contracts'

export const pictureSrc = (picture: { mime: string; data: string }) => `data:${picture.mime};base64,${picture.data}`
export const enlarge = (url: string, name?: string) => void showLarge('chat', url, name)
export function enlargedFrom(target: EventTarget | null): boolean {
  const picture = target instanceof Element ? target.closest('img') : null
  if (!(picture instanceof HTMLImageElement) || !picture.src) return false
  enlarge(picture.currentSrc || picture.src, picture.alt)
  return true
}
