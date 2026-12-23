import {
  type DateValue,
  type DurationValue,
  type LinkValue,
  type Row,
  type TaskChange,
  type Value,
  held,
  lineOfTask,
  listAsWritten,
  noteValues,
  tick,
  todayOf,
} from '@orden/bases'
import { appliedEdits, type TextEdit } from '@orden/markdown/edits'
import { type Property, keyCalled, readProperties } from '@orden/markdown/properties'
import { type ListItem, listItems, listLines, writeList, writeProperty } from '@orden/markdown/property-edits'
import { writeTask } from '@orden/markdown/task-edits'
import { readTask } from '@orden/markdown/task-line'

export interface RowChange {
  note?: Record<string, Value | null>
  task?: TaskChange
}
export function changed(text: string, row: Row, change: RowChange): string | null {
  let after = text
  for (const [key, value] of Object.entries(change.note ?? {})) {
    const was = held(row.note, key)
    const edit =
      Array.isArray(value) || (value === null && Array.isArray(was))
        ? listEdit(after, key, was, value)
        : propertyEdit(after, key, value)
    if (edit === undefined) return null
    if (edit) after = appliedEdits(after, [edit])
  }
  if (change.task && Object.keys(change.task).length) {
    if (!row.anchor) return null
    const at = lineOfTask(after, row.anchor)
    if (at === null) return null
    const { done, ...rest } = change.task
    const line = after.slice(at.from, at.to)
    if (rest.tags) rest.tags = carried(readTask(line)?.tags ?? [], row.task?.tags ?? [], rest.tags)
    const edits = writeTask(line, rest).map((edit) => ({
      from: edit.from + at.from,
      to: edit.to + at.from,
      insert: edit.insert,
    }))
    after = appliedEdits(after, edits)
    if (done != null) after = ticked(after, at.from, done)
  }
  return after
}
function ticked(text: string, from: number, done: boolean): string {
  const end = text.indexOf('\n', from)
  const line = text.slice(from, end === -1 ? text.length : end).replace(/\r$/, '')
  const fields = readTask(line)
  if (!fields || fields.done === done) return text
  const today = todayOf()
  if (done && fields.cancelled) {
    const edits = writeTask(line, { done: true, cancelledOn: null })
    return appliedEdits(
      text,
      edits.map((edit) => ({ ...edit, from: edit.from + from, to: edit.to + from })),
    )
  }
  return appliedEdits(text, tick(text, text.slice(0, from).split('\n').length - 1, today))
}
function asList(
  text: string,
  key: string,
): { property: Property; write: (items: ListItem[]) => TextEdit | null } | null {
  const empty: Property = { key, kind: 'list', value: '', items: [], from: 0, to: 0 }
  const whole = (property: Property) => ({
    property,
    write: (items: ListItem[]) => writeList(text, key, items),
  })
  const rows = readProperties(text)
  if (!rows) {
    const found = listAsWritten(text, key)
    if (found === null) return null
    if (found === 'absent') return whole(empty)
    return {
      property: found.property,
      write: (items) => ({
        from: found.from,
        to: found.to,
        insert: listLines(found.property.key, items, text),
      }),
    }
  }
  const found = keyCalled(rows, key)
  if (found?.kind === 'map') return null
  if (!found) return whole(empty)
  if (found.kind === 'list') return whole(found)
  if (found.value === '') return whole({ ...empty, key: found.key })
  return whole({
    ...empty,
    key: found.key,
    items: [found.value],
    ...(found.quoted ? { quotedItems: [true] } : {}),
  })
}
const membersOf = (value: Value | undefined): readonly Value[] =>
  Array.isArray(value) ? value : value === undefined || value === null || value === '' ? [] : [value]
function carried<T extends Value>(now: readonly T[], was: readonly T[], next: readonly T[]): T[] {
  const said = (list: readonly T[]) => new Set(list.map((one) => JSON.stringify(one)))
  if (JSON.stringify(now) === JSON.stringify(was)) return [...next]
  const [here, read, wanted] = [said(now), said(was), said(next)]
  return [
    ...now.filter((one) => wanted.has(JSON.stringify(one)) || !read.has(JSON.stringify(one))),
    ...next.filter((one) => !here.has(JSON.stringify(one)) && !read.has(JSON.stringify(one))),
  ]
}
function listEdit(
  text: string,
  key: string,
  was: Value | undefined,
  next: readonly Value[] | null,
): TextEdit | null | undefined {
  const list = asList(text, key)
  if (!list) return next === null ? writeProperty(text, key, null) : undefined
  const now = membersOf(held(noteValues(text), list.property.key))
  const items = listItems(list.property)
  const left =
    items.length === now.length
      ? items.map((item, at) => ({ item, said: JSON.stringify(now[at]), text: list.property.items[at] }))
      : []
  const after = carried(now, membersOf(was), next ?? [])
  if (next === null && !after.length) return writeProperty(text, key, null)
  const kept = after.map((one) => {
    const at = left.findIndex(({ said }) => said === JSON.stringify(one))
    return at === -1 ? undefined : left.splice(at, 1)[0]
  })
  const there = new Set(kept.map((one) => one?.text))
  const made = after.flatMap((one, at): ListItem[] => {
    const old = kept[at]
    if (old) return [old.item]
    const said = written(one) ?? ''
    if (there.has(said)) return []
    return [one === null || typeof one === 'number' || typeof one === 'boolean' ? one : said]
  })
  if (items.length && made.length === items.length && made.every((one, at) => one === items[at])) return null
  return list.write(made)
}
function propertyEdit(text: string, key: string, value: Value): TextEdit | null | undefined {
  if (value === null) return writeProperty(text, key, null)
  if (typeof value === 'boolean') return writeProperty(text, key, String(value), 'checkbox')
  if (typeof value === 'number') return writeProperty(text, key, String(value), 'number')
  const said = written(value)
  if (said === null) return undefined
  return writeProperty(text, key, said, hasKind(value, 'date') ? 'date' : 'text')
}
function hasKind<K extends 'date' | 'duration' | 'link'>(
  value: Value,
  kind: K,
): value is Extract<DateValue | DurationValue | LinkValue, { kind: K }> {
  return value !== null && typeof value === 'object' && !Array.isArray(value) && value.kind === kind
}
function written(value: Value): string | null {
  if (value === null) return ''
  if (typeof value !== 'object') return String(value)
  if (Array.isArray(value)) return value.map((one) => written(one) ?? '').join(', ')
  if (hasKind(value, 'link')) {
    return value.display ? `[[${value.target}|${value.display}]]` : `[[${value.target}]]`
  }
  if (hasKind(value, 'date')) return value.time ? `${value.iso}T${value.time}${value.zone ?? ''}` : value.iso
  if (hasKind(value, 'duration')) return `${Math.round(value.ms / 60_000)}m`
  return null
}
