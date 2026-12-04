import { log, invoke, isRecord } from '../../platform/src/api'
import { workspace } from '../../workspace/src/api'
import { isExtensionPage, isWebAddress } from '@orden/scan/web-address'
import { ownOf } from './web-data.svelte'

export async function hearPages(): Promise<() => void> {
  const { getCurrentWindow } = await import('@tauri-apps/api/window')
  const here = getCurrentWindow()
  const stops = [
    await here.listen<unknown>('orden://open-pages', (event) => {
      showPages(event.payload)
    }),
    await here.listen<unknown>('orden://open-page-kept', (event) => {
      showKept(event.payload)
    }),
  ]
  showPages(await invoke<unknown>('take_startup_pages').catch(() => []))
  return () => {
    for (const stop of stops) stop()
  }
}
const openable = (url: unknown): url is string => typeof url === 'string' && (isWebAddress(url) || isExtensionPage(url))
export function showPages(said: unknown) {
  if (!Array.isArray(said)) return
  for (const url of said) {
    if (openable(url)) workspace.openPage(url, 'front')
    else log('warn', `web: a page handed over was not one: ${String(url)}`)
  }
}
export function showKept(said: unknown) {
  if (isRecord(said) && openable(said.url) && typeof said.store === 'string')
    workspace.openPage(said.url, 'front', undefined, ownOf(said.store))
  else log('warn', 'web: a page handed over in its own web data was not one')
}
