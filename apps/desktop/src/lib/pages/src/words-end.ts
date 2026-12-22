function anchorOf(range: Range, start: boolean): Node | null {
  let anchor: Node | null = start ? range.startContainer : range.endContainer
  if (anchor.nodeType === 3) anchor = anchor.parentNode
  if (start || range.endOffset !== 0) return anchor
  do {
    while (anchor && !anchor.previousSibling) anchor = anchor.parentNode
    anchor = anchor?.previousSibling ?? null
  } while (anchor && !anchor.childNodes.length)
  return anchor
}
function besideLine(layer: HTMLElement, x: number, y: number): { text: Text; offset: number } | null {
  let best: { text: Text; offset: number; gap: number } | null = null
  for (const line of layer.querySelectorAll(':scope > :not(.end)')) {
    const box = line.getBoundingClientRect()
    if (y < box.top || y > box.bottom) continue
    if (x >= box.left && x <= box.right) return null
    const after = x > box.right
    const texts = line.ownerDocument.createTreeWalker(line, NodeFilter.SHOW_TEXT)
    const text = after ? texts.lastChild() : texts.firstChild()
    if (!(text instanceof Text)) continue
    const gap = after ? x - box.right : box.left - x
    if (!best || gap < best.gap) best = { text, offset: after ? text.length : 0, gap }
  }
  return best
}
export function wordsEnd(layer: HTMLElement): () => void {
  const doc = layer.ownerDocument
  const end = doc.createElement('div')
  end.className = 'end'
  layer.append(end)
  const leaving = new AbortController()
  const { signal } = leaving
  let down = false
  const reset = () => {
    down = false
    layer.append(end)
    layer.classList.remove('selecting')
  }
  const follow = () => {
    const selection = down ? doc.getSelection() : null
    if (!selection?.rangeCount) return
    const range = selection.getRangeAt(0)
    const { focusNode, focusOffset, isCollapsed } = selection
    const start = !isCollapsed && focusNode === range.startContainer && focusOffset === range.startOffset
    const anchor = anchorOf(range, start)
    const parent = anchor?.parentNode
    if (!anchor || anchor === end || !parent || !layer.contains(parent)) return
    parent.insertBefore(end, start ? anchor : anchor.nextSibling)
  }
  layer.addEventListener(
    'pointerdown',
    (event) => {
      if (event.pointerType !== 'mouse' || event.button !== 0) return
      down = true
      layer.classList.add('selecting')
    },
    { signal },
  )
  doc.addEventListener(
    'pointermove',
    (event) => {
      if (!down) return
      if (!(event.buttons & 1)) {
        reset()
        return
      }
      const selection = doc.getSelection()
      const anchor = selection?.anchorNode
      if (!selection?.rangeCount || !anchor || !layer.contains(anchor)) return
      const beside = besideLine(layer, event.clientX, event.clientY)
      if (!beside) return
      selection.extend(beside.text, beside.offset)
      follow()
    },
    { signal },
  )
  for (const ending of ['pointerup', 'pointercancel', 'dragstart']) {
    doc.addEventListener(ending, () => down && reset(), { signal })
  }
  doc.defaultView?.addEventListener('blur', () => down && reset(), { signal })
  doc.addEventListener('selectionchange', follow, { signal })
  return () => {
    leaving.abort()
    end.remove()
    layer.classList.remove('selecting')
  }
}
