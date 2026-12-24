import { foldName } from '@orden/markdown/links'
import { endingOf, isReserved, MOST_NAME } from '@orden/markdown/note-name'

export type NameFault = 'empty' | 'separator' | 'control' | 'dots' | 'long' | 'taken'
const SEPARATOR = /[\\/]/
const CONTROL = /\p{Cc}/u
export interface Naming {
  typed: string
  extension: string
  taken: readonly string[]
  current?: string | undefined
}
export function nameFault({ typed, extension, taken }: Naming): NameFault | null {
  const name = typed.trim()
  if (!name) return 'empty'
  if (SEPARATOR.test(name)) return 'separator'
  if (CONTROL.test(name)) return 'control'
  if (/^\.+$/.test(name)) return 'dots'
  if (Array.from(nameToWrite(name, extension)).length > MOST_NAME + extension.length) return 'long'
  const written = foldName(nameToWrite(name, extension))
  const paired = written.replace(/\.pages(\.pdf)?$/i, (_, pdf) => (pdf ? '.pages' : '.pages.pdf'))
  return taken.some((one) => [written, paired].includes(foldName(one))) ? 'taken' : null
}
export function refusedOnDisk(names: readonly string[]): Error | null {
  const device = names.find(isReserved)
  if (device === undefined) return null
  return new Error(`${device} is a name Windows keeps for a device, so a note or folder cannot be called it`)
}
export function nameToWrite(typed: string, extension: string): string {
  const name = typed.trim()
  if (!extension) return name
  if (!name.toLowerCase().endsWith(extension.toLowerCase())) return name + extension
  return name.slice(0, name.length - extension.length) + extension
}
export function extensionOf(name: string, isFolder: boolean): string {
  if (isFolder) return ''
  return endingOf(name) ?? '.md'
}
export function nameToCommit(naming: Naming & { was: string; current?: string | undefined }): string | null {
  if (nameFault(naming)) return null
  if (naming.typed.trim() === naming.was.trim()) return null
  const name = nameToWrite(naming.typed, naming.extension)
  return name === (naming.current ?? nameToWrite(naming.was, naming.extension)) ? null : name
}
const SAID: Readonly<Partial<Record<NameFault, string>>> = {
  separator: 'A name cannot hold a slash',
  control: 'A name cannot hold a control character',
  dots: 'A name cannot be only dots',
  long: 'A name holds at most 200 characters',
  taken: 'That name is taken',
}
export const faultSaid = (fault: NameFault | null): string | null => (fault && SAID[fault]) ?? null
let handed = 0
export const identifier = (): string => `${(handed++).toString(36)}-${Math.random().toString(36).slice(2, 8)}`
