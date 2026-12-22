import { opensFromOutside } from '../../platform/src/api'
import { isFileDrop, listenOver, outsideRows } from './drag-paths'

const openedOf = (transfer: DataTransfer | null) => outsideRows(transfer).filter(opensFromOutside)
export function guardDrops(opened: (paths: readonly string[]) => void): () => void {
  let ours = false
  const over = (event: DragEvent) => {
    ours = false
    if (event.defaultPrevented) return
    const opens = openedOf(event.dataTransfer).length > 0
    if (!opens && !isFileDrop(event.dataTransfer)) return
    event.preventDefault()
    ours = opens
    if (event.dataTransfer) event.dataTransfer.dropEffect = opens ? 'copy' : 'none'
  }
  const taken = (event: DragEvent) => {
    if (!ours) return
    ours = false
    event.preventDefault()
    event.stopImmediatePropagation()
    const paths = openedOf(event.dataTransfer)
    if (paths.length) opened(paths)
  }
  const drop = (event: DragEvent) => {
    if (!event.defaultPrevented && isFileDrop(event.dataTransfer)) event.preventDefault()
  }
  const unheard = listenOver(window, over)
  window.addEventListener('drop', taken, true)
  window.addEventListener('drop', drop)
  return () => {
    unheard()
    window.removeEventListener('drop', taken, true)
    window.removeEventListener('drop', drop)
  }
}
