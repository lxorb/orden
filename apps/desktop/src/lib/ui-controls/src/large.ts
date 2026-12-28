import { onceLoaded, pressLoaded, providePort } from '@orden/contracts'
import { mount, unmount } from 'svelte'

export interface LargePicture {
  readonly name: string
  readonly url: string | null
  readonly preview?: string | null | undefined
  readonly film?: boolean
  readonly save?: (event?: MouseEvent) => void
}
export const loadLightbox = onceLoaded(() => import('./Lightbox.svelte'))
providePort('pictures.large', {
  async show(url, name) {
    const { default: Lightbox } = await pressLoaded(loadLightbox)
    const onclose = () => void unmount(shown, { outro: true })
    const shown = mount(Lightbox, { target: document.body, props: { pictures: [{ url, name }], onclose } })
  },
})
