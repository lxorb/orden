import { FiltersEngine, Request } from '@ghostery/adblocker'
import type { OnBeforeRequestListenerDetails, Session } from 'electron'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

export const LISTS = [
  'https://ublockorigin.github.io/uAssets/filters/filters.min.txt',
  'https://ublockorigin.github.io/uAssets/filters/badware.min.txt',
  'https://ublockorigin.github.io/uAssets/filters/privacy.min.txt',
  'https://ublockorigin.github.io/uAssets/filters/unbreak.min.txt',
  'https://ublockorigin.github.io/uAssets/filters/quick-fixes.min.txt',
  'https://easylist.to/easylist/easylist.txt',
  'https://easylist.to/easylist/easyprivacy.txt',
  'https://pgl.yoyo.org/adservers/serverlist.php?hostformat=adblockplus&showintro=0&mimetype=plaintext',
]
export const ENGINE_FILE = 'blocking.bin'
export const OPTIONS = { loadCosmeticFilters: false, loadNetworkFilters: true, enableCompression: true }
const TRACE = !!process.env.ORDEN_ELECTRON_TRACE
let engine: FiltersEngine | null | undefined
function loaded(): FiltersEngine | null {
  if (engine !== undefined) return engine
  try {
    engine = FiltersEngine.deserialize(readFileSync(join(__dirname, ENGINE_FILE)))
  } catch (error) {
    console.error('content blocking is off: its filters could not be read', error)
    engine = null
  }
  return engine
}
type Details = Pick<OnBeforeRequestListenerDetails, 'url' | 'resourceType' | 'referrer'> & {
  frame?: { top?: { url: string } | null; url: string } | null
}
export function blocks(filters: FiltersEngine, details: Details): boolean {
  if (details.resourceType === 'mainFrame' || !/^(https?|wss?):/.test(details.url)) return false
  const source = details.frame?.top?.url ?? details.frame?.url ?? details.referrer
  const request = Request.fromRawDetails({ url: details.url, sourceUrl: source, type: details.resourceType })
  return filters.match(request).match
}
export function block(session: Session): void {
  session.webRequest.onBeforeRequest((details, answer) => {
    const filters = loaded()
    const cancel = filters !== null && blocks(filters, details)
    if (cancel && TRACE) console.error(`blocked: ${details.resourceType} ${details.url}`)
    answer({ cancel })
  })
}
