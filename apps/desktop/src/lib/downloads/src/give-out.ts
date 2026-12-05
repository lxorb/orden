import { handOut, handsOut } from '../../platform/src/api'
import { downloadStarted } from './api'

function linked(name: string, blob: Blob) {
  downloadStarted(name)
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
export function giveOut(name: string, blob: Blob): Promise<boolean> {
  if (!handsOut()) {
    linked(name, blob)
    return Promise.resolve(true)
  }
  return handOut(name, blob).then((handed) => {
    if (handed !== null) return handed
    linked(name, blob)
    return true
  })
}
