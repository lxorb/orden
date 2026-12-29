import type { Host, Info, PageId } from './host'
import type { Event as Change, PaneIndex, State } from './state'

interface App {
  state: () => State
  change: (event: Change) => void
  open: (url: string, options?: { pane?: PaneIndex; profile?: string }) => PageId
  slotOf: (id: PageId) => HTMLElement
  command: (name: string) => void
  closeLayer: () => void
  tip: (from: HTMLElement) => void
  peek: (out: boolean) => void
  host: Host
}
type Asked = { do: string; id?: string; name?: string; url?: string; pane?: PaneIndex; on?: boolean; to?: string | null }

const BITS = 10
const RING = 6
const STYLE = `
.sheet[data-mark] { background: #00ffff !important; padding: ${RING}px; border-radius: 0; box-shadow: none !important; }
.sheet[data-mark] .bar { display: none; }
.sheet[data-mark] .note { visibility: visible; background: #ff00ff; padding: 0; overflow: hidden; }
.sheet[data-mark] .note > * { visibility: hidden; }
#board { display: none; }
#check-count { position: fixed; left: 8px; bottom: 6px; display: flex; z-index: 9; pointer-events: none; }
#check-count i { width: 8px; height: 8px; background: #000; }
#check-count i:first-child { background: #f00; }
#check-count i:last-child { background: #00f; }
#check-end { position: fixed; right: 8px; bottom: 6px; width: 8px; height: 8px; background: #0f0; z-index: 9; pointer-events: none; }
#check-flip { position: fixed; left: 120px; bottom: 0; width: 24px; height: 24px; background: #000; z-index: 9; }
#check-flip.on { background: #fff; }
#check-find { position: fixed; left: 300px; top: 200px; width: 40px; height: 40px; background: #0ff; z-index: 9; }
`

export async function check(info: Info, app: App) {
  const base = info.check!
  document.head.append(Object.assign(document.createElement('style'), { textContent: STYLE }))
  const count = Object.assign(document.createElement('div'), { id: 'check-count', innerHTML: '<i></i>'.repeat(BITS + 2) })
  const cells = [...count.children].slice(1, -1) as HTMLElement[]
  document.body.append(count, Object.assign(document.createElement('div'), { id: 'check-end' }))
  let at = 0
  let counting = 0
  const step = () => {
    at = (at + 1) % 2 ** BITS
    cells.forEach((cell, bit) => (cell.style.background = (at >> bit) & 1 ? '#fff' : '#000'))
    counting = requestAnimationFrame(step)
  }
  const box = (element: Element | null | undefined) => {
    if (!element) return null
    const { x, y, width, height } = element.getBoundingClientRect()
    return [x, y, width, height]
  }
  const sheet = (id: string) => document.querySelector(`.sheet[data-id="${id}"]`)
  const LAYERS: Record<string, () => void> = {
    menu: () => document.querySelector<HTMLElement>('.sheet[data-front] [data-tip="More"]')?.click(),
    dialog: () => app.command('dialog'),
    palette: () => app.command('palette'),
    notice: () => app.command('notice'),
    tip: () => app.tip(document.querySelector<HTMLElement>('.sheet[data-front] [data-does=reload]')!),
    peek: () => app.peek(true),
  }
  const FOUND: Record<string, string> = { menu: '.menu', dialog: '.dialog', palette: '.palette', notice: '.notice', tip: '.tip', peek: '.side' }

  const answers: Record<string, (asked: Asked) => unknown> = {
    hello: () => ({ ...info, agent: navigator.userAgent, ratio: devicePixelRatio, size: [innerWidth, innerHeight] }),
    find: ({ on }) => {
      document.getElementById('check-find')?.remove()
      if (on) document.body.append(Object.assign(document.createElement('div'), { id: 'check-find' }))
    },
    flip: ({ on }) => {
      document.getElementById('check-flip')?.remove()
      if (!on) return null
      const flip = Object.assign(document.createElement('div'), { id: 'check-flip', tabIndex: 0 })
      document.body.append(flip)
      flip.addEventListener('keydown', () => flip.classList.toggle('on'))
      flip.focus()
      return box(flip)
    },
    open: ({ url, pane }) => app.open(new URL(url!, info.samples).href, { pane }),
    note: ({ pane }) => {
      const id = String(Math.random()).slice(2)
      app.change({ do: 'add', tab: { id, kind: 'note', title: 'Note' }, pane })
      return id
    },
    close: ({ id }) => {
      if (app.state().tabs.find((tab) => tab.id === id)?.kind === 'page') app.host.close(id!)
      app.change({ do: 'close', id: id! })
    },
    show: ({ id }) => app.change({ do: 'show', id: id! }),
    mark: ({ id, on }) => sheet(id!)?.toggleAttribute('data-mark', on),
    count: ({ on }) => {
      cancelAnimationFrame(counting)
      if (on) counting = requestAnimationFrame(step)
    },
    move: ({ id, pane }) => app.change({ do: 'move', id: id!, pane: pane! }),
    overview: ({ on }) => app.change({ do: 'overview', open: on! }),
    side: ({ on }) => app.change({ do: 'side', open: on! }),
    full: ({ on }) => app.change({ do: 'full', full: on ? 'window' : 'no' }),
    window: ({ id, to }) => app.host.toWindow(id!, to!),
    windows: () => app.host.windows(),
    stats: () => app.host.stats(),
    layer: ({ name, on }) => {
      if (!on) {
        app.closeLayer()
        app.peek(false)
        document.querySelectorAll<HTMLElement>('.notice button').forEach((one) => one.click())
        document.querySelector('.tip')?.remove()
        return null
      }
      LAYERS[name!]!()
      return { at, box: box(document.querySelector(FOUND[name!]!)) }
    },
    layerBox: ({ name }) => box(document.querySelector(FOUND[name!]!)),
    sheet: ({ id }) => ({ sheet: box(sheet(id!)), slot: box(sheet(id!)?.querySelector('.slot, .note')), visible: sheet(id!)?.checkVisibility({ visibilityProperty: true }) }),
    box: ({ name }) => box(document.querySelector(name!)),
    text: ({ name }) => document.querySelector(name!)?.textContent,
    state: () => ({ state: app.state(), layers: Object.keys(FOUND).filter((one) => one !== 'peek' && document.querySelector(FOUND[one]!)), focus: document.activeElement?.className, has: document.hasFocus() }),
  }

  const me = info.window
  for (;;) {
    try {
      const asked = (await (await fetch(`${base}next?window=${encodeURIComponent(me)}`)).json()) as (Asked & { ask: number }) | null
      if (!asked) continue
      let said: unknown
      try {
        said = { value: (await answers[asked.do]!(asked)) ?? null }
      } catch (fault) {
        said = { fault: String(fault) }
      }
      await fetch(`${base}done?ask=${asked.ask}`, { method: 'POST', body: JSON.stringify(said) })
    } catch {
      return
    }
  }
}
