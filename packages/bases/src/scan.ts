import { frontOf } from '@orden/markdown/front-matter'
import { headingRows, rowsOf } from '@orden/markdown/links'
import { taskAt } from '@orden/markdown/tasks'

export interface ScannedTask {
  line: number
  indent: number
  mark: string
  text: string
  section: string[]
  description?: string
  comments?: number
}
export interface Stamp {
  size: number
  mtime: number
  ctime: number
  mark?: string
}
export interface ScannedRows {
  front: string | null
  tasks: ScannedTask[]
}
const MOST_TASKS = 5000
export const LONGEST_TASK = 2000
export const LONGEST_DESCRIPTION = 300
const LIST_ITEM = /^[ \t]*(?:[-*+]|\d{1,9}[.)])(?:[ \t]+|$)/
interface Open {
  indent: number
  task: ScannedTask | null
  told: boolean
}
export function scanRows(content: string): ScannedRows {
  const tasks: ScannedTask[] = []
  const section: { level: number; text: string }[] = []
  const open: Open[] = []
  const rows = rowsOf(content)
  const heads = new Map(headingRows(rows).map((one) => [one.line, one]))
  for (const { text, line: index, matter, code } of rows) {
    if (matter || code) continue
    const line = text.replace(/\r$/, '')
    const heading = heads.get(index)
    if (heading) {
      while ((section.at(-1)?.level ?? 0) >= heading.level) section.pop()
      section.push(heading)
      open.length = 0
      continue
    }
    const task = taskAt(line)
    const scanned =
      task && tasks.length < MOST_TASKS
        ? {
            line: index,
            indent: task.indent,
            mark: task.mark,
            text: clipped(line.slice(task.marker), LONGEST_TASK),
            section: section.map((one) => one.text),
          }
        : null
    if (scanned) tasks.push(scanned)
    under(open, line, task !== null, scanned)
  }
  return { front: frontOf(content), tasks }
}
function under(open: Open[], line: string, isTask: boolean, task: ScannedTask | null) {
  const words = line.trim()
  if (!words) return
  const indent = line.length - line.trimStart().length
  while ((open.at(-1)?.indent ?? -1) >= indent) open.pop()
  const owner = open.at(-1)
  if (isTask || LIST_ITEM.test(line)) {
    if (owner?.task) {
      owner.told = true
      if (!isTask) owner.task.comments = (owner.task.comments ?? 0) + 1
    }
    open.push({ indent, task, told: false })
  } else if (owner?.task && !owner.told && owner.task.description === undefined) {
    owner.task.description = clipped(words, LONGEST_DESCRIPTION)
  }
}
const clipped = (text: string, most: number): string =>
  text.length <= most ? text : Array.from(text).slice(0, most).join('')
