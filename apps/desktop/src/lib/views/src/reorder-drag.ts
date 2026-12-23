import { type Pull, pull } from './drag.svelte'

const SLOP = 6
export interface Carry {
  id: string
  among: string
  across?: boolean
  touch?: boolean
  place: (moving: string, target: string, after: boolean) => void
}
function landsAfter(at: number, start: number, size: number): boolean {
  return at > start + size / 2
}
export function reorderDrag(node: HTMLElement, start: Carry) {
  let carry = start
  let pulling: Pull | null = null
  let over: { row: HTMLElement; after: boolean } | null = null
  const mark = (next: typeof over) => {
    over?.row.classList.remove('is-before', 'is-after')
    over = next
    over?.row.classList.add(over.after ? 'is-after' : 'is-before')
  }
  const carried = () => node.closest<HTMLElement>(`[data-${carry.among}]`) ?? node
  const lift = () => {
    carried().classList.add('is-carried')
    window.getSelection()?.removeAllRanges()
    document.documentElement.classList.add('orden-unselectable')
  }
  const move = (event: PointerEvent) => {
    const row = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>(`[data-${carry.among}]`)
    if (!row || row === carried()) {
      mark(null)
      return
    }
    const box = row.getBoundingClientRect()
    const after = carry.across
      ? landsAfter(event.clientX, box.left, box.width)
      : landsAfter(event.clientY, box.top, box.height)
    if (over?.row !== row || over.after !== after) mark({ row, after })
  }
  const down = (event: PointerEvent) => {
    if (!carry.id || event.button !== 0 || (event.pointerType === 'touch' && !carry.touch)) return
    if (event.target instanceof Element && event.target.closest('input, [data-resizes]')) return
    const next = pull(event, {
      slop: SLOP,
      lift,
      move,
      end(up) {
        const target = over
        pulling = null
        mark(null)
        carried().classList.remove('is-carried')
        document.documentElement.classList.remove('orden-unselectable')
        const id = target?.row.dataset[carry.among]
        if (up && target && id) carry.place(carry.id, id, target.after)
      },
    })
    if (next) pulling = next
  }
  node.addEventListener('pointerdown', down)
  return {
    update(next: Carry) {
      carry = next
    },
    destroy() {
      pulling?.cancel()
      node.removeEventListener('pointerdown', down)
    },
  }
}
