import { onceLoaded, pressLoaded, providePort } from '@orden/contracts'
import { mount, unmount } from 'svelte'
import { readable } from '../../ui-kit/src/api'

const loadLightbox = onceLoaded(() => import('./Lightbox.svelte'))
let shut: () => void = () => undefined
providePort('pictures.large', {
  show(source, pictures, start) {
    shut()
    const { style } = document.documentElement
    let shown: object | null = null
    let over = false
    let lower: () => void = () => undefined
    const onclose = () => {
      if (over) return
      over = true
      if (!shown) return
      lower()
      void unmount(shown, { outro: true })
    }
    shut = onclose
    void pressLoaded(loadLightbox).then(({ default: Lightbox }) => {
      if (over) return
      lower = $effect.root(() => {
        $effect(() => {
          if (!readable(source)) return
          style.setProperty('--z-notice', 'var(--z-menu)')
          return () => style.removeProperty('--z-notice')
        })
      })
      shown = mount(Lightbox, { target: document.body, props: { source, pictures, start, onclose } })
    })
    return onclose
  },
})
