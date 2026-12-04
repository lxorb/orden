export const IDENTIFIER = 'so.orden.Orden.Electron'
export const NAME = 'Orden Electron'
export const CORE = 'orden-core'
export const HELPER = `${CORE}.app`
export const LAUNCHER = 'orden-electron'
export const X11 = '--ozone-platform=x11'
export function coreIn(resources: string, platform: NodeJS.Platform): string[] {
  if (platform === 'darwin') return [resources, '..', 'Frameworks', HELPER, 'Contents', 'MacOS', CORE]
  return [resources, platform === 'win32' ? `${CORE}.exe` : CORE]
}
