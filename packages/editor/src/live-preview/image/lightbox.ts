import { element } from '../../element'

export function openLightbox(src: string, alt: string, back: { focus: () => void } | null = null) {
  const image = element('img', '', { src, alt, draggable: 'false' })
  const caption = alt ? [element('figcaption', '', {}, alt)] : []
  const backdrop = element(
    'div',
    'orden-lightbox',
    { 'data-covers': 'all', role: 'dialog', 'aria-modal': 'true', 'aria-label': alt || 'Picture' },
    element('figure', 'orden-lightbox-figure', {}, image, ...caption),
  )
  let closing = false
  const close = () => {
    if (closing) return
    closing = true
    document.removeEventListener('keydown', onKey, true)
    backdrop.classList.add('is-closing')
    const done = () => backdrop.remove()
    backdrop.addEventListener('animationend', done, { once: true })
    window.setTimeout(done, 300)
    back?.focus()
  }
  const onKey = (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return
    event.preventDefault()
    event.stopPropagation()
    close()
  }
  const fits = () => image.naturalWidth <= image.clientWidth + 1 && image.naturalHeight <= image.clientHeight + 1
  image.addEventListener('load', () => backdrop.classList.toggle('can-zoom', !fits()))
  image.addEventListener('click', (event) => {
    event.stopPropagation()
    if (backdrop.classList.contains('is-actual')) {
      backdrop.classList.remove('is-actual')
      backdrop.classList.toggle('can-zoom', !fits())
    } else if (!fits()) {
      backdrop.classList.add('is-actual')
    } else {
      close()
    }
  })
  backdrop.addEventListener('click', close)
  document.addEventListener('keydown', onKey, true)
  document.body.append(backdrop)
}
