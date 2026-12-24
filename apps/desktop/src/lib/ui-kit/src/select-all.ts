import { each, hear } from './hear'

export function focusWhen(node: HTMLElement, wanted: boolean) {
  if (wanted) node.focus()
}
const MEANT = ['keydown', 'pointerdown', 'input'] as const
function takes(node: HTMLInputElement, place: (node: HTMLInputElement) => void) {
  const take = () => {
    node.focus()
    place(node)
  }
  const settled = () => {
    cancelAnimationFrame(again)
    unheard()
  }
  take()
  const again = requestAnimationFrame(() => {
    settled()
    take()
  })
  const unheard = hear(window, each(MEANT, settled), { capture: true })
  return { destroy: settled }
}
export function selectAll(node: HTMLInputElement) {
  return takes(node, (field) => field.select())
}
export function caretAtEnd(node: HTMLInputElement) {
  return takes(node, (field) => field.setSelectionRange(field.value.length, field.value.length))
}
export function selectStem(node: HTMLInputElement) {
  return takes(node, (field) => {
    const dot = field.value.lastIndexOf('.')
    field.setSelectionRange(0, dot > 0 ? dot : field.value.length)
  })
}
