import { contextBridge, ipcRenderer } from 'electron'

contextBridge.executeInMainWorld({
  func: (ask: (kind: string, text: string, value: string) => { yes: boolean; value: string }) => {
    window.alert = (text?: unknown) => void ask('alert', String(text ?? ''), '')
    window.confirm = (text?: string) => ask('confirm', String(text ?? ''), '').yes
    window.prompt = (text?: string, value?: string) => {
      const said = ask('prompt', String(text ?? ''), String(value ?? ''))
      return said.yes ? said.value : null
    }
  },
  args: [(kind: string, text: string, value: string) => ipcRenderer.sendSync('ask', kind, text, value)],
})
