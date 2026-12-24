import { noteValues } from './note-values'
import type { ScannedTask, Stamp } from './scan'
import { fileInfo, taskRowsOf } from './task-rows'
import type { Row, Value } from './types'

export interface NoteRead {
  path: string
  front: string | null
  tasks: readonly ScannedTask[]
  stamp: Stamp | null
  tags: readonly string[]
  links: readonly { target: string; embed: boolean }[]
  meta?: Readonly<Record<string, string>> | null | undefined
}
export interface SpaceAt {
  root: string
  name: string
}
export function rowsOf({ root, name }: SpaceAt, read: NoteRead): Row[] {
  const file = fileInfo(read, name)
  const note: Record<string, Value> = {
    ...(read.front === null ? {} : noteValues(read.front)),
    ...(read.meta ?? {}),
  }
  const tasks = taskRowsOf(root, read.path, read.tasks, file, note)
  const own: Row = { kind: 'note', root, path: read.path, file, note }
  return [own, ...tasks]
}
