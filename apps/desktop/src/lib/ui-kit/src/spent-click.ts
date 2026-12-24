import { hear } from './hear'

const WITHIN = 700
let armed: (() => void) | null = null
export function spendClick(press: { pointerType: string }, any = false): void {
  if ((press.pointerType === 'mouse' && !any) || armed) return
  const spend = (event: Event) => {
    event.preventDefault()
    event.stopImmediatePropagation()
    done()
  }
  const timer = setTimeout(() => done(), WITHIN)
  const done = () => {
    clearTimeout(timer)
    unheard()
    armed = null
  }
  const unheard = hear(window, { click: spend, auxclick: spend, pointerdown: done }, { capture: true })
  armed = done
}
