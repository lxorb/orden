import { atBackEdge, follows, turnOf } from '../../../ui-kit/src/api'

const MOST = 80
const SLOP = 12
export interface Swiping {
  id: string
  top: number
  far: number
}
export function pulledBy(across: number, down: number, going: boolean): number | null {
  if (!going && Math.abs(down) > SLOP && Math.abs(down) > Math.abs(across)) return null
  if (!going && across < SLOP) return 0
  return Math.max(0, Math.min(MOST, across))
}
export const replies = (across: number, down: number) => turnOf(across, down) === -1
export function swipeReply(
  node: HTMLElement,
  heard: { moved: (swiping: Swiping | null) => void; reply: (id: string) => void },
): { destroy: () => void } {
  const rowOf = ({ target }: TouchEvent) =>
    target instanceof Element && !target.closest('input, textarea, [contenteditable], [data-no-swipe]')
      ? target.closest<HTMLElement>('[data-message]')
      : null
  return follows(node, {
    passive: true,
    takes: (event, touch) => !!rowOf(event) && !atBackEdge(touch.clientX),
    claims(dx, dy) {
      const by = pulledBy(dx, dy, false)
      return by === null ? false : by > 0 || null
    },
    begin(event) {
      const row = rowOf(event)
      const id = row?.dataset.message
      let answers = false
      const undone = () => {
        if (row) row.style.translate = ''
        heard.moved(null)
      }
      return {
        move(dx, dy) {
          answers = replies(dx, dy)
          const by = pulledBy(dx, dy, true) ?? 0
          if (!row || !id) return
          row.style.translate = `${String(by)}px 0`
          const top = (row.parentElement?.offsetTop ?? 0) + row.offsetHeight / 2
          heard.moved({ id, top, far: Math.min(1, by / (MOST * 0.7)) })
        },
        drop() {
          undone()
          if (answers && id) heard.reply(id)
        },
        undone,
      }
    },
  })
}
