import { onceLoaded, pressLoaded, providePort } from '@orden/contracts'
import { mount, unmount } from 'svelte'

const loadLightbox = onceLoaded(() => import('./Lightbox.svelte'))
let shut: () => void = () => undefined
providePort('pictures.large', {
  show(pictures, start) {
    shut()
    const { style } = document.documentElement
    let shown: object | null = null
    let over = false
    const onclose = () => {
      if (over) return
      over = true
      if (!shown) return
      style.removeProperty('--z-notice')
      void unmount(shown, { outro: true })
    }
    shut = onclose
    void pressLoaded(loadLightbox).then(({ default: Lightbox }) => {
      if (over) return
      style.setProperty('--z-notice', 'var(--z-menu)')
      shown = mount(Lightbox, { target: document.body, props: { pictures, start, onclose } })
    })
    return onclose
  },
})
