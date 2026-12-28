import { asRecord, folderOf, isString, parsed, tried, withinSpace } from '../../platform/src/api'

export interface Spec {
  shell: string
  folder: string | null
  key: string
  name: string | null
  icon?: string
  iconColor?: string
  via?: string
  answered?: string | undefined
}
const SSH = 'ssh:'
export function hostShell(id: string): string {
  return `${SSH}${id}`
}
export function hostIdOf(shell: string): string | null {
  return shell.startsWith(SSH) && shell.length > SSH.length ? shell.slice(SSH.length) : null
}
export const filled = (value: unknown): string | null => (isString(value) && value ? value : null)
export function readSpec(text: string): Spec | null {
  const value = asRecord(parsed(text))
  const shell = filled(value.shell)
  if (shell === null) return null
  const name = filled(value.name)
  const icon = filled(value.icon)
  const iconColor = icon && filled(value.iconColor)
  const via = hostIdOf(shell) === null ? null : filled(value.via)
  const key = filled(value.key) ?? ''
  return {
    shell,
    folder: filled(value.folder),
    key,
    name: name?.trim() ? name : null,
    ...(icon ? { icon } : {}),
    ...(iconColor ? { iconColor } : {}),
    ...(via ? { via } : {}),
    ...(key && value.answered === key ? { answered: key } : {}),
  }
}
export const folderAsked = (text: string): string | null => filled(asRecord(parsed(text)).folder)
export function writeSpec({ shell, folder, key, name, icon, iconColor, via, answered }: Spec): string {
  return JSON.stringify({
    shell,
    folder,
    key,
    ...(name ? { name } : {}),
    ...(icon ? { icon } : {}),
    ...(icon && iconColor ? { iconColor } : {}),
    ...(via && hostIdOf(shell) !== null ? { via } : {}),
    ...(answered ? { answered } : {}),
  })
}
export function startingFolder(showing: string | null, space: string | null, roots: readonly string[]): string | null {
  if (showing !== null && !roots.some((root) => withinSpace(root, showing) !== null)) {
    const folder = folderOf(showing)
    if (folder) return folder
  }
  return space
}
export function reportedFolder(code: 7 | 9, data: string, windows: boolean, wsl: boolean): string | null {
  if (code === 9) {
    if (!data.startsWith('9;')) return null
    const path = data.slice(2).replace(/^"(.*)"$/, '$1')
    return path ? path : null
  }
  const match = /^file:\/\/[^/]*(\/.*)$/.exec(data)
  if (!match?.[1]) return null
  const [, said] = match
  const path = tried(() => decodeURIComponent(said)) ?? said
  if (!windows || wsl) return path
  const drive = /^\/([A-Za-z])(?::?)(\/.*)?$/.exec(path)
  if (!drive?.[1]) return null
  return `${drive[1].toUpperCase()}:${(drive[2] ?? '/').replace(/\//g, '\\')}`
}
