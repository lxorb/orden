import { contextBridge, ipcRenderer } from 'electron'

contextBridge.executeInMainWorld({
  func: (ask: (message: string, value: string) => string | null) => {
    const asked = function prompt(message: unknown = '', value: unknown = ''): string | null {
      return ask(String(message), String(value))
    }
    Object.defineProperty(window, 'prompt', { value: asked, writable: true, configurable: true, enumerable: true })
  },
  args: [
    (message: string, value: string) => ipcRenderer.sendSync('orden:agent-prompt', message, value) as string | null,
  ],
})
