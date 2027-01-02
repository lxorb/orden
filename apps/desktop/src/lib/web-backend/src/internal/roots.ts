import { internal, isRecord } from '../../../platform/src/api'
import type { Rows } from '../web/store'
import type { InternalFolder } from './folder'

export interface Mounted {
  root: string
  web: string
  folder: InternalFolder
  rows: Rows
  from: string | null
}
const mounted = new Map<string, Mounted>()
const spelled = (path: string) => path.replace(/\\/g, '/').replace(/\/+$/, '')
export function mountRoot(one: Mounted): Mounted {
  mounted.set(spelled(one.root), one)
  internal.routed = forInternal
  internal.file = bytesOf
  return one
}
export const unmount = (root: string) => mounted.delete(spelled(root))
export interface At {
  mount: Mounted
  inside: string
  web: string
}
export function mountOf(path: string): At | null {
  if (!mounted.size) return null
  const at = spelled(path)
  for (const [root, mount] of mounted) {
    if (at !== root && !at.startsWith(`${root}/`)) continue
    return { mount, inside: at.slice(root.length + 1), web: mount.web + at.slice(root.length) }
  }
  return null
}
export function rootAt(path: string): Mounted | null {
  const found = mountOf(path)
  return found?.inside === '' ? found.mount : null
}
export function mounts(): Mounted[] {
  return [...mounted.values()]
}
export const FILE_COMMANDS = new Set([
  'read_note',
  'look_note',
  'write_note',
  'write_bytes',
  'delete_note',
  'rename_note',
  'copy_path',
  'create_folder',
  'fresh_folder',
  'delete_folder',
  'remove_empty_folder',
  'read_tree',
  'path_exists',
  'trash_item',
  'trash_words',
  'save_asset',
  'read_asset',
  'read_file',
  'file_stamp',
  'set_file_times',
  'file_there',
  'gone_from',
  'unshown_in',
  'root_there',
  'root_identity',
  'held_at',
])
export const TRASH_COMMANDS = new Set(['list_trash', 'restore_trash', 'purge_trash', 'purge_trash_older_than'])
const ON_DISK: Record<string, readonly string[]> = { pty_spawn: ['folder'], same_pdf: ['space'] }
export const PATH_ARGS = ['path', 'root', 'from', 'to', 'notePath'] as const
export function forInternal(command: string, args: Record<string, unknown> = {}): boolean {
  if (TRASH_COMMANDS.has(command)) return mounted.size > 0
  return (ON_DISK[command] ?? (FILE_COMMANDS.has(command) ? PATH_ARGS : [])).some((key) => {
    const asked = args[key]
    const value = isRecord(asked) ? asked.only : asked
    return typeof value === 'string' && mountOf(value) !== null
  })
}
function bytesOf(path: string): string | null {
  const found = mountOf(path)
  const entry = found?.mount.folder.atNow(found.inside)
  return entry?.key ? (found?.mount.folder.bytes.where(entry.key) ?? null) : null
}
