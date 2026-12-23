import { type FileInfo, noteValues, type Row, type TaskRow, taskHash, type Value } from '@orden/bases'
import { readTask } from '@orden/markdown/task-line'

function fileAt(path: string, space: string, extra: Partial<FileInfo> = {}): FileInfo {
  const name = path.slice(path.lastIndexOf('/') + 1)
  const dot = name.lastIndexOf('.')
  return {
    space,
    name,
    basename: dot === -1 ? name : name.slice(0, dot),
    path,
    folder: path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '',
    ext: dot === -1 ? '' : name.slice(dot + 1),
    size: 100,
    ctime: new Date(2026, 0, 1).getTime(),
    mtime: new Date(2026, 9, 1, 12).getTime(),
    tags: [],
    links: [],
    embeds: [],
    ...extra,
  }
}
export const noteRow = (
  path: string,
  note: string | Record<string, Value> = {},
  file: Partial<FileInfo> = {},
  space = 'Notes',
): Row => ({
  kind: 'note',
  root: `/${space}`,
  path,
  file: fileAt(path, space, file),
  note: typeof note === 'string' ? noteValues(note) : note,
})
export function taskRow(
  path: string,
  line: string,
  at = 0,
  more: Partial<Pick<TaskRow, 'section' | 'parent' | 'indent'>> & { space?: string } = {},
): Row {
  const fields = readTask(line)
  if (!fields) throw new Error(`not a task: ${line}`)
  const task: TaskRow = { ...fields, section: more.section ?? [], indent: more.indent ?? 0 }
  if (more.parent !== undefined) task.parent = more.parent
  const space = more.space ?? 'Notes'
  return {
    kind: 'task',
    root: `/${space}`,
    path,
    anchor: { line: at, hash: taskHash(fields.text) },
    file: fileAt(path, space),
    note: {},
    task,
  }
}
