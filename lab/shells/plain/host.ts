import type { Host, HostEvent, PageId } from '../../ui/host'

const frames = new Map<PageId, HTMLIFrameElement>()
let hear: (event: HostEvent) => void = () => {}

export const host: Host = {
  async start(heard) {
    hear = heard
    return {
      name: 'Plain iframe',
      engine: /(Chrome|Firefox|Version)\/[\d.]+/.exec(navigator.userAgent)?.[0].replace('/', ' ') ?? 'Unknown',
      patches: [],
      samples: `http://127.0.0.1:${location.port}/samples/`,
      check: new URLSearchParams(location.search).get('check'),
      window: crypto.randomUUID(),
      first: !opener,
    }
  },
  create(id, url) {
    const frame = document.createElement('iframe')
    frame.src = url
    frame.allow = 'fullscreen; clipboard-read; clipboard-write; geolocation; camera; microphone'
    frame.style.cssText = 'display:block;width:100%;height:100%;border:0'
    frame.addEventListener('load', () => hear({ on: 'loading', id, loading: false }))
    frames.set(id, frame)
  },
  mount(id, element) {
    element.append(frames.get(id)!)
  },
  close(id) {
    frames.get(id)?.remove()
    frames.delete(id)
  },
  act(id, act) {
    const frame = frames.get(id)
    if (!frame) return
    if (act.do === 'focus') frame.focus()
    if (act.do === 'go') frame.src = act.url
    if (act.do === 'reload') {
      hear({ on: 'loading', id, loading: true })
      frame.src = frame.src
    }
  },
  answer() {},
  claim() {},
  async toWindow() {
    return false
  },
  newWindow() {
    open(location.href, '_blank', 'popup')
  },
  fullWindow(full) {
    if (full) void document.documentElement.requestFullscreen()
    else if (document.fullscreenElement) void document.exitFullscreen()
  },
  async windows() {
    return []
  },
  async stats() {
    return null
  },
}
