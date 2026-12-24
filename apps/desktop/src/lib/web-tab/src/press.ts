import { hear } from '../../ui-kit/src/api'

let down = false
const waiting: (() => void)[] = []
export const press: { on: Element | null } = { on: null }
function ended() {
  down = false
  for (const run of waiting.splice(0)) setTimeout(run, 0)
}
if (typeof window !== 'undefined')
  hear(
    window,
    {
      pointerdown: ({ target }) => {
        down = true
        press.on = target instanceof Element ? target : null
      },
      pointerup: ended,
      pointercancel: ended,
    },
    true,
  )
export function afterPress(run: () => void) {
  if (down) waiting.push(run)
  else run()
}
