import { isLeaving } from '../../parting/src/api'
import { log, invoke, isRecord } from '../../platform/src/api'
import { workspace } from '../../workspace/src/api'
import { isExtensionPage, isWebAddress } from '@orden/scan/web-address'
import { ownOf } from './web-data.svelte'

export async function hearPages(): Promise<() => void> {
  const { getCurrentWindow } = await import('@tauri-apps/api/window')
  const stop = await getCurrentWindow().listen('orden://open-pages', () => void takePages())
  await takePages()
  return stop
}
async function takePages() {
  if (!isLeaving()) showPages(await invoke<unknown>('take_startup_pages').catch(() => []))
}
const openable = (url: unknown): url is string => typeof url === 'string' && (isWebAddress(url) || isExtensionPage(url))
function kept(said: unknown): { url: string; apart: string | null; inPrivate: boolean } | null {
  if (!isRecord(said) || !openable(said.url) || typeof said.private !== 'boolean') return null
  if (said.store === null) return { url: said.url, apart: null, inPrivate: said.private }
  return typeof said.store === 'string' && !said.private
    ? { url: said.url, apart: ownOf(said.store), inPrivate: false }
    : null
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
