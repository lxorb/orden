import { log, invoke, isRecord } from '../../platform/src/api'
import { workspace } from '../../workspace/src/api'
import { isExtensionPage, isWebAddress } from '@orden/scan/web-address'
import { ownOf } from './web-data.svelte'

export async function hearPages(): Promise<() => void> {
  const { getCurrentWindow } = await import('@tauri-apps/api/window')
  const stop = await getCurrentWindow().listen<unknown>('orden://open-pages', (event) => {
    showPages(event.payload)
  })
  showPages(await invoke<unknown>('take_startup_pages').catch(() => []))
  return stop
}
const openable = (url: unknown): url is string => typeof url === 'string' && (isWebAddress(url) || isExtensionPage(url))
function kept(said: unknown): { url: string; apart: string | null; inPrivate: boolean } | null {
  if (!isRecord(said) || !openable(said.url) || typeof said.private !== 'boolean') return null
  if (said.store === null) return { url: said.url, apart: null, inPrivate: said.private }
  const apart = typeof said.store === 'string' && !said.private ? ownOf(said.store) : null
  return apart ? { url: said.url, apart, inPrivate: false } : null
}
export function showPages(said: unknown) {
  if (!Array.isArray(said)) return
  for (const one of said) {
    const page = kept(one)
    if (openable(one)) workspace.openPage(one, 'front')
    else if (page) workspace.openPage(page.url, 'front', undefined, { apart: page.apart, inPrivate: page.inPrivate })
    else log('warn', `web: a page handed over was not one: ${JSON.stringify(one)}`)
  }
}
