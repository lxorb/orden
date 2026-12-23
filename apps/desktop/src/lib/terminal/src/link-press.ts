import { tabAsk } from '../../workspace/src/api'

function take(event: MouseEvent) {
  event.preventDefault()
  event.stopPropagation()
}
export function linkPresses(host: HTMLElement, open: (uri: string, event: MouseEvent) => void) {
  let pointed: string | null = null
  let pressing: string | null = null
  let spent = false
  const on = (name: 'mousedown' | 'mouseup' | 'click' | 'auxclick', heard: (event: MouseEvent) => void) =>
    host.addEventListener(name, heard, true)
  on('mousedown', (event) => {
    spent = false
    pressing = tabAsk(event) === 'plain' ? null : pointed
    if (pressing !== null) take(event)
  })
  on('mouseup', (event) => {
    if (pressing === null) return
    take(event)
    if (pointed === pressing) open(pressing, event)
    pressing = null
    spent = true
  })
  const spend = (event: MouseEvent) => {
    if (spent) take(event)
    spent = false
  }
  on('click', spend)
  on('auxclick', spend)
  return (uri: string | null) => {
    pointed = uri
  }
}
