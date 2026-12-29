import type { Host, HostEvent, PageId } from '../../ui/host.ts'
import type { Bridge } from './wire.ts'

export const lab = (window as unknown as { lab: Bridge }).lab

export interface Surface {
  mount(id: PageId, element: HTMLElement): void
  close(id: PageId): void
  focus(id: PageId): void
  start(): void
  element?(id: PageId): HTMLElement | undefined
}

export function hostOf(surface: Surface): Host {
  return {
    async start(hear) {
      const said = await lab.call('start')
      surface.start()
      lab.hear((event: HostEvent) => {
        if (event.on === 'depart') surface.close(event.id)
        const from = event.on === 'menu' ? surface.element?.(event.id)?.getBoundingClientRect() : undefined
        if (event.on === 'menu' && from) event.menu = { ...event.menu, x: event.menu.x - from.x, y: event.menu.y - from.y }
        hear(event)
      })
      for (const page of said.pages) hear({ on: 'arrive', page })
      return said.info
    },
    create: (id, url, profile) => lab.tell('create', id, url, profile),
    mount: (id, element) => surface.mount(id, element),
    close: (id) => {
      surface.close(id)
      lab.tell('close', id)
    },
    act: (id, act) => {
      if (act.do === 'focus') surface.focus(id)
      lab.tell('act', id, act)
    },
    answer: (ask, yes, value) => lab.tell('answer', ask, yes, value),
    claim: (keys) => lab.tell('claim', keys),
    toWindow: (id, window) => lab.call('toWindow', id, window),
    newWindow: () => lab.tell('newWindow'),
    fullWindow: (full) => lab.tell('fullWindow', full),
    windows: () => lab.call('windows'),
    stats: () => lab.call('stats'),
  }
}
