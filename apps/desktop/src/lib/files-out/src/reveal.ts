import { isDesktop, platform, quietly, tried } from '../../platform/src/api'
import { busy } from '../../ui-kit/src/api'
import { diskPathOf } from '../../web-backend/src/api'

export const showLabel = (system: string = platform()): string =>
  system === 'macos' ? 'Show in Finder' : 'Show in folder'
const decoded = (text: string): string => tried(() => decodeURIComponent(text)) ?? text
export function remotePath(path: string): boolean {
  const said = path.trim()
  if (/^file:/i.test(said)) {
    const rest = decoded(said.slice(5))
    const host = /^[\\/]{2}([^\\/]*)/.exec(rest)
    if (!host) return remotePath(rest)
    const name = host[1] ?? ''
    return (name !== '' && name.toLowerCase() !== 'localhost') || remotePath(rest.slice(host[0].length))
  }
  const device = /^(?:[\\/]{2}[?.]|[\\/]\?\?)[\\/](.*)$/s.exec(said)
  if (device) return !/^[a-z]:(?:[\\/]|$)/i.test(device[1] ?? '')
  return /^[\\/]{2}/.test(said)
}
export async function revealed(path: string): Promise<boolean> {
  if (!isDesktop || remotePath(path)) return true
  const disk = await diskPathOf(path)
  const { revealItemInDir } = await import('@tauri-apps/plugin-opener')
  return (await revealItemInDir(disk).then(() => true, quietly)) ?? false
}
export async function reveal(path: string): Promise<void> {
  if (!(await revealed(path))) busy.failed('That file could not be read')
}
