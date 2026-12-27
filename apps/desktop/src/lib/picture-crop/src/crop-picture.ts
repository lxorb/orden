import { onceLoaded, pressLoaded } from '@orden/contracts'
import { mount, unmount } from 'svelte'
import { isKeptPicture, isRemote } from '../../platform/src/api'
import { unlocks } from '../../protect/src/api'
import type { PictureSize } from '../../ui-controls/src/api'

const cropping = onceLoaded(() => import('./CropPicture.svelte'))
const STILL = /\.(?:png|jpe?g|webp|avif|bmp)(?:[?#].*)?$/i
export const croppable = (src: string, drawn: HTMLImageElement | null | undefined): drawn is HTMLImageElement =>
  !!drawn?.naturalWidth && !drawn.src.startsWith('data:') && STILL.test(src) && (!isRemote(src) || isKeptPicture(src))
export async function cropPicture(
  drawn: HTMLImageElement,
  notePath: string,
  place: (stored: string, size: PictureSize) => boolean,
): Promise<void> {
  const until = unlocks.held
  const props = {
    address: drawn.src,
    size: { width: drawn.naturalWidth, height: drawn.naturalHeight },
    notePath,
    place,
  }
  const { default: CropPicture } = await pressLoaded(cropping)
  if (until.aborted) return
  let shown: ReturnType<typeof mount> | null = null
  const onclose = () => {
    if (shown) void unmount(shown, { outro: true })
    shown = null
  }
  shown = mount(CropPicture, { target: document.body, props: { ...props, onclose } })
  until.addEventListener('abort', onclose, { once: true })
}
