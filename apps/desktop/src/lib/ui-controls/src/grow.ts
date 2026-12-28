import type { Action } from 'svelte/action'

export const grow: Action<HTMLTextAreaElement, unknown> = (field) => {
  if (typeof CSS !== 'undefined' && CSS.supports('field-sizing', 'content')) return {}
  const fit = () => {
    const style = getComputedStyle(field)
    const borders = parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth)
    field.style.height = 'auto'
    field.style.height = `${String(field.scrollHeight + borders)}px`
  }
  field.addEventListener('input', fit)
  fit()
  return {
    update: () => requestAnimationFrame(fit),
    destroy: () => field.removeEventListener('input', fit),
  }
}
