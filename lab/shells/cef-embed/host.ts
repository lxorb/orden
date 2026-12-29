import type { Host, HostEvent, Info, PageId } from '../../ui/host'

type Told = { event: HostEvent } | { embed: PageId; content: string } | { answer: number; value: unknown }

declare global {
  function tell(message: string): void
  var told: (message: Told) => void
}

const contents = new Map<PageId, string>()
const elements = new Map<PageId, HTMLElement>()
const answers = new Map<number, (value: never) => void>()
let asked = 0
let hear: (event: HostEvent) => void = () => {}

const say = (message: object) => tell(JSON.stringify(message))
const ask = <T>(message: object) =>
  new Promise<T>((done) => {
    answers.set(++asked, done)
    say({ ...message, answer: asked })
  })
const forget = (id: PageId) => {
  contents.delete(id)
  elements.delete(id)
}

function show(id: PageId) {
  const element = elements.get(id)
  const content = contents.get(id)
  if (!element || !content) return
  const page = document.createElement('embed')
  page.style.cssText = 'display:block;width:100%;height:100%'
  page.dataset.contentId = content
  page.dataset.allowPinchZoom = ''
  page.type = 'application/x-chromium-surface-embed'
  element.replaceChildren(page)
}

globalThis.told = (message) => {
  if ('answer' in message) {
    answers.get(message.answer)?.(message.value as never)
    answers.delete(message.answer)
  } else if ('embed' in message) {
    contents.set(message.embed, message.content)
    show(message.embed)
  } else {
    const { event } = message
    if (event.on === 'depart') forget(event.id)
    if (event.on === 'menu') {
      const { x, y } = elements.get(event.id)!.getBoundingClientRect()
      event.menu.x -= x
      event.menu.y -= y
    }
    hear(event)
  }
}

export const host: Host = {
  start(heard) {
    hear = heard
    return ask<Info>({ do: 'start' })
  },
  create: (id, url, profile) => say({ do: 'create', id, url, profile }),
  mount(id, element) {
    elements.set(id, element)
    show(id)
  },
  close(id) {
    forget(id)
    say({ do: 'close', id })
  },
  act(id, act) {
    if (act.do === 'focus') elements.get(id)?.querySelector('embed')?.focus()
    else say({ do: 'act', id, act })
  },
  answer: (ask, yes, value) => say({ do: 'answer', ask, yes, value: value ?? '' }),
  claim: (keys) => say({ do: 'claim', keys }),
  toWindow: (id, window) => ask<boolean>({ do: 'toWindow', id, window: window ?? '' }),
  newWindow: () => say({ do: 'newWindow' }),
  fullWindow: (full) => say({ do: 'fullWindow', full }),
  windows: () => ask({ do: 'windows' }),
  stats: () => ask({ do: 'stats' }),
}
