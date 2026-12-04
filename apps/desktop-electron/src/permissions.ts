import type { Session } from 'electron'

export const OWN = [
  'media',
  'clipboard-read',
  'clipboard-sanitized-write',
  'fullscreen',
  'local-network-access',
  'local-network',
  'loopback-network',
] as const
const MEDIA = new Set(['audio', 'video'])
export function own(url: string | undefined): boolean {
  if (!url) return false
  try {
    const said = new URL(url)
    return said.protocol === 'tauri:' && said.host === 'localhost'
  } catch {
    return false
  }
}
export function allowed(permission: string, url: string | undefined, media: readonly string[] = []): boolean {
  if (!own(url) || !(OWN as readonly string[]).includes(permission)) return false
  return permission !== 'media' || media.every((kind) => MEDIA.has(kind))
}
export function guard(session: Session): void {
  session.setPermissionRequestHandler((_contents, permission, decide, details) => {
    const media = 'mediaTypes' in details ? (details.mediaTypes ?? []) : []
    decide(allowed(permission, details.requestingUrl, media))
  })
  session.setPermissionCheckHandler((_contents, permission, origin, details) => {
    const media = details.mediaType && details.mediaType !== 'unknown' ? [details.mediaType] : []
    return allowed(permission, details.requestingUrl ?? origin, media)
  })
  session.setDevicePermissionHandler(() => false)
}
