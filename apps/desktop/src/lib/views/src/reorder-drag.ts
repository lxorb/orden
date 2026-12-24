import { drags, type Grip } from '../../ui-kit/src/api'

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
  const grip = (carry: Carry): Grip | null =>
    carry.id === ''
      ? null
      : {
          slop: SLOP,
          takes: (down) => down.pointerType !== 'touch' || !!carry.touch,
          lift() {
            const row = `[data-${carry.among}]`
            const carried = node.closest<HTMLElement>(row) ?? node
            let over: { row: HTMLElement; after: boolean } | null = null
            const mark = (next: typeof over) => {
              over?.row.classList.remove('is-before', 'is-after')
              over = next
              over?.row.classList.add(over.after ? 'is-after' : 'is-before')
            }
            const done = () => {
              mark(null)
              carried.classList.remove('is-carried')
            }
            carried.classList.add('is-carried')
            window.getSelection()?.removeAllRanges()
            return {
              move({ clientX, clientY }) {
                const under = document.elementFromPoint(clientX, clientY)?.closest<HTMLElement>(row)
                if (!under || under === carried) {
                  mark(null)
                  return
                }
                const box = under.getBoundingClientRect()
                const after = carry.across
                  ? landsAfter(clientX, box.left, box.width)
                  : landsAfter(clientY, box.top, box.height)
                if (over?.row !== under || over.after !== after) mark({ row: under, after })
              },
              drop() {
                const target = over
                done()
                const id = target?.row.dataset[carry.among]
                if (target && id) carry.place(carry.id, id, target.after)
              },
              undone: done,
            }
          },
        }
  const held = drags(node, grip(start))
  return { update: (next: Carry) => held.update(grip(next)), destroy: held.destroy }
}
