import { contextBridge, ipcRenderer } from 'electron'
import pass from 'page:web_pass'
import pointer from 'page:web_pointer'
import select from 'page:web_select'
import swipe from 'page:web_swipe'

interface Navigate extends Event {
  destination: { url: string; index: number; sameDocument: boolean }
  navigationType: string
  formData: FormData | null
}
interface Here {
  navigation: EventTarget & { currentEntry: { index: number } | null }
  __ordenPass?: { fill: (asked: unknown) => boolean }
  ordenSelectPick?: (id: unknown, index: unknown) => boolean
}
const here = globalThis as unknown as Here

contextBridge.executeInMainWorld({
  func: (ask: (message: string, value: string) => string | null) => {
    const asked = function prompt(message: unknown = '', value: unknown = ''): string | null {
      return ask(String(message), String(value))
    }
    Object.defineProperty(window, 'prompt', { value: asked, writable: true, configurable: true, enumerable: true })
  },
  args: [(message: string, value: string) => ipcRenderer.sendSync('orden:prompt', message, value) as string | null],
})
here.navigation.addEventListener('navigate', (heard) => {
  const event = heard as Navigate
  if (event.destination.sameDocument) return
  const by = event.destination.index - (here.navigation.currentEntry?.index ?? 0)
  ipcRenderer.send('orden:going', event.formData ? '' : event.destination.url, event.navigationType, by)
})
const note = (what: string) => ipcRenderer.send('orden:note', `${location.href} ${document.readyState} ${what}`)
note('start')
const look = () => {
  const inputs = [...document.querySelectorAll('input')]
  const one = inputs[0]
  const box = one?.getBoundingClientRect()
  return `vis=${document.visibilityState} view=${innerWidth}x${innerHeight} inputs=${inputs.length} first=${one ? `${one.checkVisibility({ opacityProperty: true, visibilityProperty: true })} ${box?.width}x${box?.height}@${box?.left},${box?.top}` : '-'} pass=${typeof (here as any).__ordenPass}`
}
const saying = (part: string) => (words: unknown) => {
  if (part === 'pass') note(`said pass ${String(words).slice(0, 160)}`)
  if (typeof words === 'string') ipcRenderer.send('orden:page', part, words)
}
Object.assign(here, {
  ordenPass: saying('pass'),
  ordenSwiped: saying('swipe'),
  ordenPointed: saying('pointer'),
  ordenSelect: saying('select'),
})
swipe()
pointer()
void (ipcRenderer.invoke('orden:parts') as Promise<{ pass?: boolean; select?: boolean } | null>).then((parts) => {
  note(`parts ${JSON.stringify(parts)} ${look()}`)
  if (parts?.pass) pass()
  if (parts?.select) select()
  note(`after pass ${look()}`)
  let n = 0
  const timer = setInterval(() => {
    note(`look ${n} ${look()}`)
    if (++n >= 16) clearInterval(timer)
  }, 600)
})
ipcRenderer.on('orden:do', (_event, id: number, what: string, asked: { id?: unknown; index?: unknown }) => {
  let done = false
  try {
    if (what === 'fill') done = here.__ordenPass?.fill(asked) === true
    else if (what === 'pick') done = here.ordenSelectPick?.(asked.id, asked.index) === true
  } catch {
    done = false
  }
  ipcRenderer.send('orden:done', id, done)
})
