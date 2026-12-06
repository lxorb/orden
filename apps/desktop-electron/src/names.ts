const UNNAMED = 'so.orden.Orden.Electron'
export function configured(config: string | undefined, key: 'identifier' | 'version'): string | undefined {
  try {
    const said: unknown = JSON.parse(config ?? '{}')
    const value = typeof said === 'object' && said !== null ? (said as Record<string, unknown>)[key] : undefined
    return typeof value === 'string' && value ? value : undefined
  } catch {
    return undefined
  }
}
export const IDENTIFIER = configured(process.env.TAURI_CONFIG, 'identifier') ?? UNNAMED
export const NAME = 'Orden Electron'
export const CORE = 'orden-core'
export const NOTIFIER = 'orden-notify'
const HELPER = `${CORE}.app`
export const LAUNCHER = 'orden-electron'
export const X11 = '--ozone-platform=x11'
export function coreIn(resources: string, platform: NodeJS.Platform): string[] {
  if (platform === 'darwin') return [resources, '..', 'Frameworks', HELPER, 'Contents', 'MacOS', CORE]
  return [resources, platform === 'win32' ? `${CORE}.exe` : CORE]
}
