import { on } from 'svelte/events'
import { untilDragOver } from '../../platform/src/api'
import { type EdgePeek, fullscreen, overlays, viewport } from '../../ui-kit/src/api'
import { alone, workspace } from '../../workspace/src/api'

export function peekAtEdge(peek: EdgePeek, aside: () => HTMLElement | undefined): () => void {
  let carrying = false
  const dragged = (event: DragEvent) => {
    carrying = !!aside()?.contains(event.target as Node)
    if (carrying) untilDragOver(() => (carrying = false))
  }
  const heard = [
    peek.watch({
      may: () =>
        workspace.openOn('left') === null &&
        !viewport.drawer &&
        !fullscreen.hides &&
        !alone.on &&
        workspace.panes.fills === null &&
        overlays.depth === 0,
      top: () => aside()?.parentElement?.getBoundingClientRect().top ?? 0,
      over: (x, y) => {
        const box = aside()?.getBoundingClientRect()
        return !!box && x >= box.left && x <= box.right && y >= box.top && y <= box.bottom
      },
      busy: () => {
        const on = document.activeElement
        const typing =
          !!on &&
          !!aside()?.contains(on) &&
          (on.matches('input, textarea') || on.closest('[contenteditable="true"]') !== null)
        return carrying || typing || overlays.depth > 1
      },
    }),
    on(window, 'pointermove', (event) => peek.moved(event), { passive: true, capture: true }),
    on(document, 'mouseout', (event) => event.relatedTarget === null && peek.away()),
    on(window, 'dragstart', dragged, { capture: true }),
  ]
  return () => {
    for (const unheard of heard) unheard()
  }
}
