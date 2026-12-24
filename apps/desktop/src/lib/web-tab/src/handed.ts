import type { LaunchArrived } from '../../crate/src/api'
import { invoke, log, takesHanded } from '../../platform/src/api'
import { hearHere } from '../../windows/src/api'
import { workspace } from '../../workspace/src/api'
import { isExtensionPage, isWebAddress } from '@orden/scan/web-address'
import { ownOf } from './web-data.svelte'

export async function hearPages(): Promise<() => void> {
  const stop = await hearHere('orden://open-pages', () => void takePages())
  await takePages()
  return stop
}
const takePages = takesHanded((shown) => invoke('take_startup', { handed: 'pages', shown }), showPage)
const openable = (url: string) => isWebAddress(url) || isExtensionPage(url)
export function showPage(page: LaunchArrived) {
  if (typeof page === 'string') {
    if (openable(page)) return workspace.openPage(page, 'front')
  } else if (openable(page.url)) {
    const { url, store, private: inPrivate } = page
    if (store === null || !inPrivate) {
      return workspace.openPage(url, 'front', undefined, { apart: store && ownOf(store), inPrivate })
    }
  }
  log('warn', `web: a page handed over was not one: ${JSON.stringify(page)}`)
}
