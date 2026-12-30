import type { Attachment } from 'svelte/attachments'
import { hear } from './hear'

export function fades(down = false): Attachment<HTMLElement> {
  return (node) => {
    node.dataset.fades = down ? 'down' : 'across'
    const measure = () => {
      const at = down ? node.scrollTop : Math.abs(node.scrollLeft)
      const seen = down ? node.clientHeight : node.clientWidth
      const whole = down ? node.scrollHeight : node.scrollWidth
      node.toggleAttribute('data-fade-start', at > 1)
      node.toggleAttribute('data-fade-end', at + seen < whole - 1)
    }
    const sizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    const watch = () => {
      sizes?.disconnect()
      sizes?.observe(node)
      for (const one of node.children) sizes?.observe(one)
      measure()
    }
    const kids = typeof MutationObserver === 'undefined' ? null : new MutationObserver(watch)
    kids?.observe(node, { childList: true })
    const unheard = hear(node, { scroll: measure }, { passive: true })
    watch()
    return () => {
      sizes?.disconnect()
      kids?.disconnect()
      unheard()
      for (const one of ['data-fades', 'data-fade-start', 'data-fade-end']) node.removeAttribute(one)
    }
  }
}
