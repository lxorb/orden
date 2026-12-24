import { pdfOfSidecar } from '@orden/markdown/links'
import { SvelteMap } from 'svelte/reactivity'
import { pathKey, windows } from '../../platform/src/api'

const written = new SvelteMap<string, number>()
export function inEveryWindow(kind: string, heard: (path: string) => void): (path: string) => void {
  windows.hear(kind, ({ path }) => {
    if (typeof path === 'string') heard(path)
  })
  return (path) => {
    heard(path)
    if (!windows.alone) windows.say(kind, { path })
  }
}
export const marksWritten = inEveryWindow('marks-written', (path) => {
  const key = pathKey(path)
  written.set(key, (written.get(key) ?? 0) + 1)
})
export function sheetArrived(path: string): void {
  const pdf = pdfOfSidecar(path)
  if (pdf !== null) marksWritten(pdf)
}
export const marksFromOutside = (path: string): number => written.get(pathKey(path)) ?? 0
