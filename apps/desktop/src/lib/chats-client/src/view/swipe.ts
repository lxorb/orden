import { follows } from '../../../ui-kit/src/api'
import { atBackEdge, keepsSwipe, turnOf } from '../../../ui-kit/src/late'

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
  return follows(node, {
    takes({ target }, touch) {
      if (!(target instanceof Element) || atBackEdge(touch.clientX)) return null
      if (target.closest('input, textarea, [contenteditable]') || keepsSwipe(target, node)) return null
      const row = target.closest<HTMLElement>('[data-message]')
      const id = row?.dataset.message
      if (!row || !id) return null
      let answers = false
      const undone = () => {
        row.style.translate = ''
        heard.moved(null)
      }
      return (across, down) => {
        const begun = pulledBy(across, down, false)
        if (begun === null) return 'leaves'
        if (begun === 0) return 'waits'
        return {
          move(dx, dy) {
            answers = replies(dx, dy)
            const by = pulledBy(dx, dy, true) ?? 0
            row.style.translate = `${String(by)}px 0`
            const top = (row.parentElement?.offsetTop ?? 0) + row.offsetHeight / 2
            heard.moved({ id, top, far: Math.min(1, by / (MOST * 0.7)) })
          },
          drop() {
            undone()
            if (answers) heard.reply(id)
          },
          undone,
        }
      }
    },
  })
}
