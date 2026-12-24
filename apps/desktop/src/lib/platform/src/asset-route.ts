import { normalise } from './web-paths'
import { mimeOfPath, UNKNOWN_TYPE } from './mime'

export const ASSET_PLACE = 'data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=#'
export const assetType = (path: string, stored?: string): string => mimeOfPath(path) ?? stored ?? UNKNOWN_TYPE
export const assetPlace = (path: string): string =>
  ASSET_PLACE + normalise(path).split('/').map(encodeURIComponent).join('/')
export function placedAsset(url: string): string | null {
  if (!url.startsWith(ASSET_PLACE)) return null
  try {
    return normalise(decodeURIComponent(url.slice(ASSET_PLACE.length)))
  } catch {
    return null
  }
}
