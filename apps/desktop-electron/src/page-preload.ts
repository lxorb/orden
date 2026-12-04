import { contextBridge, ipcRenderer } from 'electron'

interface Navigate extends Event {
  destination: { url: string; index: number; sameDocument: boolean }
  navigationType: string
  formData: FormData | null
}
const { navigation } = globalThis as unknown as {
  navigation: EventTarget & { currentEntry: { index: number } | null }
}

contextBridge.executeInMainWorld({
  func: (ask: (message: string, value: string) => string | null) => {
    const asked = function prompt(message: unknown = '', value: unknown = ''): string | null {
      return ask(String(message), String(value))
    }
    Object.defineProperty(window, 'prompt', { value: asked, writable: true, configurable: true, enumerable: true })
  },
  args: [(message: string, value: string) => ipcRenderer.sendSync('orden:prompt', message, value) as string | null],
})
navigation.addEventListener('navigate', (heard) => {
  const event = heard as Navigate
  if (event.destination.sameDocument) return
  const by = event.destination.index - (navigation.currentEntry?.index ?? 0)
  ipcRenderer.send('orden:going', event.formData ? '' : event.destination.url, event.navigationType, by)
})
