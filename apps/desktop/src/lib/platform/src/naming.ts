import { foldName } from '@orden/markdown/links'
import { endingOf, isAgentsName, MOST_NAME } from '@orden/markdown/note-name'

export type NameFault = 'empty' | 'separator' | 'control' | 'dots' | 'agents' | 'long' | 'taken'
const SEPARATOR = /[\\/]/
const CONTROL = /\p{Cc}/u
export interface Naming {
  typed: string
  extension: string
  taken: readonly string[]
  current?: string | undefined
}
export function nameFault({ typed, extension, taken, current }: Naming): NameFault | null {
  const name = typed.trim()
  if (!name) return 'empty'
  if (SEPARATOR.test(name)) return 'separator'
  if (CONTROL.test(name)) return 'control'
  if (/^\.+$/.test(name)) return 'dots'
  if (Array.from(nameToWrite(name, extension)).length > MOST_NAME + extension.length) return 'long'
  if (isAgentsName(nameToWrite(name, extension)) && !(current && isAgentsName(current))) {
    return 'agents'
  }
  const written = foldName(nameToWrite(name, extension))
  const paired = written.replace(/\.pages(\.pdf)?$/i, (_, pdf) => (pdf ? '.pages' : '.pages.pdf'))
  return taken.some((one) => [written, paired].includes(foldName(one))) ? 'taken' : null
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
export function faultSaid(fault: NameFault | null): string | null {
  switch (fault) {
    case 'separator':
      return 'A name cannot hold a slash'
    case 'control':
      return 'A name cannot hold a control character'
    case 'dots':
      return 'A name cannot be only dots'
    case 'long':
      return 'A name holds at most 200 characters'
    case 'taken':
      return 'That name is taken'
    case 'agents':
      return "AGENTS is this space's agent instructions"
    case 'empty':
    case null:
      return null
  }
}
