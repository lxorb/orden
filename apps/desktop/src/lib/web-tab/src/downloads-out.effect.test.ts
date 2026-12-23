import { providePort } from '@orden/contracts'
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const opened: unknown[] = []
const system: unknown[] = []
const copied: unknown[] = []
vi.mock('../../platform/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/api')>()),
  invoke: (command: string, args?: Record<string, unknown>) => {
    if (command === 'web_download_open' && args?.withSystem) system.push(args.id)
    return Promise.resolve(undefined)
  },
}))
vi.mock('../../pdf/src/api', () => ({
  handed: () => Promise.resolve({ showPdfs: (paths: unknown) => Promise.resolve(opened.push(paths)) }),
}))
const { loadWebDownloads, webDownloads } = await import('./api')
const { downloads, readDownload } = await webDownloads()
const { default: WebDownloads } = await loadWebDownloads()
const { carried, dropOver, guardDrops, landing } = await import('../../ui-kit/src/api')
const { fileMark, MARKS } = await import('../../marks/src/api')
const { dropOnList } = await import('../../workspace/src/api')
class Transfer {
  private readonly kept = new Map<string, string>()
  readonly files = []
  dropEffect = 'none'
  effectAllowed = 'uninitialized'
  get types() {
    return [...this.kept.keys()]
  }
  setData = (type: string, value: string) => void this.kept.set(type, value)
  getData = (type: string) => this.kept.get(type) ?? ''
}
type State = 'going' | 'done' | 'failed'
function listed(name: string, state: State = 'done', id = 1) {
  const said = { id, tab: 't', url: 'https://a.example/f', name, path: `/home/me/Downloads/${name}`, state }
  const one = readDownload(said)
  if (one) downloads.list = [...downloads.list, one]
}
let shown: Record<string, unknown> | undefined
let sidebar: HTMLElement
let strip: HTMLElement
let stops: (() => void)[] = []
function row(name: string): HTMLButtonElement {
  shown ??= mount(WebDownloads, { target: document.body, props: { onclose: () => undefined } })
  flushSync()
  const found = [...document.querySelectorAll<HTMLButtonElement>('.downloads .file')].find((one) => one.title === name)
  if (!found) throw new Error(`no row for ${name}`)
  return found
}
function fired(type: string, on: Element, transfer: Transfer): Event {
  const event = Object.assign(new Event(type, { bubbles: true, cancelable: true }), { dataTransfer: transfer })
  on.dispatchEvent(event)
  return event
}
function dragged(name: string, onto: Element): string {
  const from = row(name)
  const transfer = new Transfer()
  fired('dragstart', from, transfer)
  fired('dragover', onto, transfer)
  if (transfer.dropEffect !== 'none') fired('drop', onto, transfer)
  fired('dragend', from, transfer)
  return transfer.dropEffect
}
function drawn(icon: (typeof MARKS)['file']): string[] {
  return icon.map(([tag, attrs]) => `${tag} ${String(attrs.d ?? '')}`)
}
beforeEach(() => {
  sidebar = document.body.appendChild(document.createElement('div'))
  strip = document.body.appendChild(document.createElement('div'))
  const over = dropOver(sidebar, (event) => {
    const how = landing(event, 'linux')
    if (!how || !event.dataTransfer) return
    event.preventDefault()
    event.dataTransfer.dropEffect = how
  })
  sidebar.addEventListener('drop', (event) => {
    event.preventDefault()
    dropOnList(event, '/spaces/Work')
  })
  stops = [
    () => over && over.destroy?.(),
    guardDrops((paths) => void opened.push(paths)),
    providePort('explorer.carry', {
      carry: (paths, into, how) => {
        copied.push([how, ...paths, into])
        return Promise.resolve([])
      },
    }),
  ]
})
afterEach(async () => {
  if (shown) await unmount(shown)
  shown = undefined
  for (const stop of stops) stop()
  document.body.innerHTML = ''
  downloads.list = []
  opened.length = system.length = copied.length = 0
})
describe('a download of a kind Orden opens from outside a space', () => {
  test.each(['Idea.md', 'paper.pdf', 'list.txt', 'page.html'])(
    '%s wears the mark of its kind, on its way too',
    (name) => {
      listed(name)
      listed(`next ${name}`, 'going', 2)
      for (const one of [name, `next ${name}`]) {
        const marks = [...row(one).querySelectorAll(':scope > svg > *')]
        expect(marks.map((mark) => `${mark.tagName} ${mark.getAttribute('d') ?? ''}`)).toEqual(
          drawn(MARKS[fileMark(name)]),
        )
      }
      expect(fileMark(name)).not.toBe('file')
    },
  )
  test('opens in Orden when it is pressed, from where it lies', async () => {
    listed('Idea.md')
    row('Idea.md').click()
    await vi.waitFor(() => expect(opened).toEqual([['/home/me/Downloads/Idea.md']]))
    expect(system).toEqual([])
  })
  test('is copied into the space when it is dropped on the file list, and not opened', () => {
    listed('Idea.md')
    expect(row('Idea.md').draggable).toBe(true)
    expect(dragged('Idea.md', sidebar)).toBe('copy')
    expect(copied).toEqual([['copy', '/home/me/Downloads/Idea.md', '/spaces/Work']])
    expect(opened).toEqual([])
    expect(carried()).toEqual([])
  })
  test('opens and is not copied when it is dropped on the tab bar', () => {
    listed('Idea.md')
    expect(dragged('Idea.md', strip)).toBe('copy')
    expect(opened).toEqual([['/home/me/Downloads/Idea.md']])
    expect(copied).toEqual([])
  })
  test.each(['going', 'failed'] as const)('is neither pressed nor dragged while it is %s', (state) => {
    listed('Idea.md', state)
    row('Idea.md').click()
    expect(row('Idea.md').disabled).toBe(true)
    expect(row('Idea.md').draggable).toBe(false)
    expect(opened).toEqual([])
  })
})
test('a download of any other kind, whatever its name ends to look like, goes to the system by its id', () => {
  for (const [at, name] of ['setup.exe', 'notes.md.exe', 'page.html.desktop'].entries()) listed(name, 'done', at + 1)
  for (const { name } of downloads.list) {
    expect(row(name).draggable).toBe(false)
    row(name).click()
  }
  expect(system).toEqual([1, 2, 3])
  expect(opened).toEqual([])
})
