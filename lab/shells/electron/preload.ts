import { contextBridge, ipcRenderer } from 'electron'
import type { Bridge } from './wire.ts'

const bridge: Bridge = {
  call: (name, ...said) => ipcRenderer.invoke('call', name, ...said),
  tell: (name, ...said) => ipcRenderer.send('tell', name, ...said),
  hear: (listen) => {
    ipcRenderer.on('event', (_from, event) => listen(event))
  },
}
contextBridge.exposeInMainWorld('lab', bridge)
