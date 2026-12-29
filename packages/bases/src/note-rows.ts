import { noteValues } from './note-values'
import type { Stamp } from './scan'
import type { FileInfo, Row, Value } from './types'

export interface NoteRead {
  path: string
  front: string | null
  stamp: Stamp | null
  tags: readonly string[]
  links: readonly { target: string; embed: boolean }[]
  meta?: Readonly<Record<string, string>> | null | undefined
}
export interface SpaceAt {
  root: string
  name: string
}
const NONE: never[] = []
Object.freeze(NONE)
function fileInfo(read: NoteRead, space: string): FileInfo {
  const name = read.path.slice(read.path.lastIndexOf('/') + 1)
  const dot = name.lastIndexOf('.')
  const slash = read.path.lastIndexOf('/')
  return {
    name,
    basename: dot > 0 ? name.slice(0, dot) : name,
    path: read.path,
    space,
    folder: slash === -1 ? '' : read.path.slice(0, slash),
    ext: dot > 0 ? name.slice(dot + 1) : '',
    size: read.stamp?.size ?? 0,
    ctime: read.stamp?.ctime ?? 0,
    mtime: read.stamp?.mtime ?? 0,
    tags: read.tags.length ? [...read.tags] : NONE,
    links: targets(read.links, false),
    embeds: targets(read.links, true),
  }
}
function targets(links: NoteRead['links'], embeds: boolean): string[] {
  const out = links.filter((one) => one.embed === embeds && one.target).map((one) => one.target)
  return out.length ? out : NONE
}
export function rowOf({ root, name }: SpaceAt, read: NoteRead): Row {
  const note: Record<string, Value> = {
    ...(read.front === null ? {} : noteValues(read.front)),
    ...(read.meta ?? {}),
  }
  return { root, path: read.path, file: fileInfo(read, name), note }
}
