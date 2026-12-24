import type { Field } from '../types'
import { Collector, fieldOf, loginOrNoteOf } from './build'
import { csvRows } from './csv'
import type { Imported } from './types'

function folderOf(folder: string, name: string): { folder: string; title: string } {
  const path = folder.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')
  if (path !== '' || !name.includes('/')) return { folder: path, title: name }
  const at = name.lastIndexOf('/')
  return { folder: name.slice(0, at).replace(/^\/+/, ''), title: name.slice(at + 1) }
}
function rfFieldsOf(cells: readonly string[], login: string, password: string): Field[] {
  const fields: Field[] = []
  for (const cell of cells) {
    const parts = cell.split(',')
    if (parts.length < 5) continue
    const name = (parts[0] ?? '').replace(/\$$/, '')
    const type = parts[3] ?? ''
    const value = parts.slice(4).join(',')
    if (value === '' || value === login || value === password) continue
    fields.push(fieldOf(name, value, type === 'pwd' ? 'hidden' : 'text'))
  }
  return fields
}
export function parseRoboForm(text: string): Imported {
  const into = new Collector('RoboForm')
  const [head = [], ...rows] = csvRows(text)
  const names = head.map((one) => one.trim().toLowerCase())
  const extraAt = names.indexOf('rffieldsv2')
  for (const row of rows) {
    const cell = (name: string): string => row[names.indexOf(name)] ?? ''
    const { folder, title } = folderOf(cell('folder'), cell('name'))
    const [username, password] = [cell('login'), cell('pwd')]
    const fields = extraAt < 0 ? [] : rfFieldsOf(row.slice(extraAt), username, password)
    const urls = [cell('url'), cell('matchurl')]
    into.add(loginOrNoteOf({ title, note: cell('note'), username, password, urls, fields }), { folder })
  }
  return into.result()
}
