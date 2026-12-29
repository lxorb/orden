import { h, say } from './dom'
import { icon } from './icons'
import type { Host, Info } from './host'

const EVERY = 2000
const SPAN = 1000

export function board(host: Host, info: Info): HTMLElement[] {
  const frame = h('b')
  const memory = h('b', {}, 'Not told')
  const processes = h('b', {}, 'Not told')
  const row = (name: string, value: HTMLElement) => h('div', { class: 'fact' }, h('span', {}, name), value)
  const more = h(
    'div',
    { class: 'facts', role: 'region', 'aria-label': 'Facts' },
    row('Engine', h('b', {}, info.engine)),
    row('Frame', frame),
    row('Memory', memory),
    row('Processes', processes),
    h('h2', {}, info.patches.length ? `${info.patches.length} ${info.patches.length === 1 ? 'patch' : 'patches'}` : 'No patches'),
    info.patches.length ? h('ol', {}, ...info.patches.map((one) => h('li', {}, one))) : null,
  )
  let run = 0
  let asking = 0
  const ask = async () => {
    const said = await host.stats()
    if (!said) return
    say(memory, `${Math.round(said.memory / 2 ** 20)} MB`)
    say(processes, String(said.processes))
  }
  const watch = () => {
    let from = performance.now()
    let last = from
    let count = 0
    let worst = 0
    run = requestAnimationFrame(function tick(now) {
      worst = Math.max(worst, now - last)
      last = now
      count++
      if (now - from >= SPAN) {
        say(frame, `${((now - from) / count).toFixed(1)} ms, longest ${worst.toFixed(1)}`)
        from = now
        count = 0
        worst = 0
      }
      run = requestAnimationFrame(tick)
    })
    void ask()
    asking = setInterval(ask, EVERY)
  }
  const show = (open: boolean) => {
    more.hidden = !open
    head.setAttribute('aria-expanded', String(open))
    head.toggleAttribute('data-open', open)
    cancelAnimationFrame(run)
    clearInterval(asking)
    if (open) watch()
  }
  const head = h(
    'button',
    {
      type: 'button',
      class: 'shell-name',
      onclick: () => show(more.hidden),
      onkeydown: (event: KeyboardEvent) => {
        if (event.key !== 'Escape' || more.hidden) return
        event.stopPropagation()
        show(false)
      },
    },
    h('span', { class: 'cut' }, info.name),
    icon('down'),
  )
  show(false)
  return [head, more]
}
