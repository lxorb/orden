const MEANT = ['keydown', 'pointerdown', 'input']
function takes(node: HTMLInputElement, place: (node: HTMLInputElement) => void) {
  const take = () => {
    node.focus()
    place(node)
  }
  const settled = () => {
    cancelAnimationFrame(again)
    for (const one of MEANT) window.removeEventListener(one, settled, true)
  }
  take()
  const again = requestAnimationFrame(() => {
    settled()
    take()
  })
  for (const one of MEANT) window.addEventListener(one, settled, true)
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
