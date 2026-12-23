import { fromBase64, MIME_TYPES } from '../../platform/src/api'
import { taskLine } from '@orden/markdown/task-edits'
import { NO_PRIORITY, plainTaskWords, type Remind } from '@orden/markdown/task-line'
import { dayOf, noteText, wallClock, type Meta } from './meta'
import { md5 } from './md5'
import { Names, safeName, titleFrom } from './names'
import type { ImportPlan, Planned } from './plan'
import { encodeTarget } from '@orden/markdown/links'
import type { Source } from './sources'
import { element, elements, plainText, textOf, textsOf } from './xml'
import { counted } from './counted'
import { attachmentsMissing } from '../../ui-kit/src/api'
import { pageMarkdown } from './from-page'
import { pageOf } from './html'

const ASSETS = 'assets'
const EXTENSIONS: Readonly<Record<string, string>> = {
  ...Object.fromEntries(
    Object.entries(MIME_TYPES)
      .reverse()
      .map(([extension, mime]) => [mime, extension]),
  ),
  'audio/x-m4a': 'm4a',
  'audio/m4a': 'm4a',
  'audio/x-wav': 'wav',
  'audio/wave': 'wav',
  'audio/amr': 'amr',
  'text/plain': 'txt',
  'text/html': 'html',
  'text/csv': 'csv',
  'application/rtf': 'rtf',
  'application/zip': 'zip',
  'application/msword': 'doc',
  'application/vnd.ms-excel': 'xls',
  'application/vnd.ms-powerpoint': 'ppt',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
}
interface Attachment {
  path: string
  mime: string
}
export async function readEvernote(sources: readonly Source[]): Promise<ImportPlan> {
  const names = new Names()
  const written: Planned[] = []
  const lost: string[] = []
  const skipped: string[] = []
  let encrypted = 0
  let reminders = 0
  let missing = 0
  const stored = new Map<string, string>()
  const perNotebook = sources.length > 1
  for (const source of sources) {
    const xml = await source.text()
    const notebook = perNotebook ? safeName((source.path.split('/').pop() ?? '').replace(/\.enex$/i, '')) : ''
    const notes = elements(xml, 'note')
    if (!notes.length) skipped.push(source.path)
    for (const note of notes) {
      const content = textOf(note.inner, 'content') ?? ''
      const attachments = new Map<string, Attachment>()
      let unreadable = 0
      for (const resource of elements(note.inner, 'resource')) {
        const bytes = bytesOf(element(resource.inner, 'data')?.inner ?? '')
        if (!bytes?.length) {
          unreadable += 1
          continue
        }
        const mime = (textOf(resource.inner, 'mime') ?? '').trim().toLowerCase()
        const hash = md5(bytes)
        let path = stored.get(hash)
        if (!path) {
          const said = textOf(resource.inner, 'file-name')
          path = names.free(`${ASSETS}/${fileName(said, mime, hash)}`)
          stored.set(hash, path)
          written.push({ kind: 'file', path, bytes: () => Promise.resolve(bytes) })
        }
        attachments.set(hash, { path, mime })
      }
      const groups = tasksOf(note.inner)
      const body = withoutEvernote(content, attachments, groups, !!notebook)
      encrypted += body.encrypted
      missing += Math.max(unreadable, body.missing)
      const attributes = element(note.inner, 'note-attributes')?.inner ?? ''
      if (hadReminder(attributes)) reminders += 1
      const words = withTasks(pageMarkdown(body.html), body.order, groups)
      const said = textOf(note.inner, 'title')?.trim()
      const title = (said ? safeName(said) : titleFrom(words)) ?? 'Untitled'
      const path = names.free(`${notebook ? `${notebook}/` : ''}${title}.md`)
      const meta: Meta = { tags: textsOf(note.inner, 'tag') }
      const made = dayOf(textOf(note.inner, 'created')?.trim())
      const changed = dayOf(textOf(note.inner, 'updated')?.trim())
      if (made) meta.date = made
      if (changed) meta.updated = changed
      const extra: [string, string][] = []
      const origin = textOf(attributes, 'source-url')?.trim()
      if (origin) extra.push(['source', origin])
      const author = textOf(attributes, 'author')?.trim()
      if (author) extra.push(['author', author])
      if (extra.length) meta.extra = extra
      written.push({ kind: 'note', path, text: noteText(title, words, meta) })
    }
  }
  if (encrypted) {
    lost.push(
      counted(encrypted, 'passage is', 'passages are') +
        ' encrypted, and nothing can read ' +
        (encrypted === 1 ? 'it' : 'them') +
        ' without Evernote',
    )
  }
  if (reminders) {
    lost.push(counted(reminders, 'note', 'notes') + ' had a reminder, which the export does not carry')
  }
  if (missing) lost.push(attachmentsMissing(missing))
  return { format: 'evernote', files: written, lost, skipped }
}
function bytesOf(inner: string): Uint8Array | null {
  try {
    return fromBase64(plainText(inner))
  } catch {
    return null
  }
}
function hadReminder(attributes: string): boolean {
  if (textOf(attributes, 'reminder-time')?.trim()) return true
  const order = textOf(attributes, 'reminder-order')?.trim() ?? ''
  return order !== '' && !/^0+$/.test(order)
}
function fileName(said: string | null, mime: string, hash: string): string {
  const whole = said?.trim() ?? ''
  const own = /^(?:[A-Za-z]:)?[\\/]/.test(whole) ? (whole.split(/[\\/]/).pop() ?? '') : whole
  const named = own ? safeName(own) : ''
  if (named && /\.[A-Za-z0-9]*[A-Za-z][A-Za-z0-9]*$/.test(named)) return named
  const subtype = mime.split('/')[1]?.replace(/^x-/, '') ?? ''
  const extension = EXTENSIONS[mime] ?? (/^[a-z0-9]{1,8}$/.test(subtype) ? subtype : 'bin')
  return named ? `${named}.${extension}` : `${hash.slice(0, 16)}.${extension}`
}
interface EvernoteTask {
  line: string
  weight: string
}
const PLACE = '\uE001'
function tasksOf(note: string): Map<string, string[]> {
  const groups = new Map<string, EvernoteTask[]>()
  for (const task of elements(note, 'task')) {
    const group = textOf(task.inner, 'taskGroupNoteLevelID')?.trim() ?? ''
    const held = groups.get(group) ?? []
    held.push(taskOf(task.inner))
    groups.set(group, held)
  }
  return new Map(
    [...groups].map(([group, tasks]) => [
      group,
      tasks
        .map((task, at) => ({ task, at }))
        .sort((one, other) =>
          one.task.weight === other.task.weight ? one.at - other.at : one.task.weight < other.task.weight ? -1 : 1,
        )
        .map(({ task }) => task.line),
    ]),
  )
}
function taskOf(inner: string): EvernoteTask {
  const own = inner.replace(/<reminder\b[\s\S]*?<\/reminder>/gi, '')
  const zone = zoneIn(own)
  const done = textOf(own, 'taskStatus')?.trim().toLowerCase() === 'completed'
  const due = momentOf(textOf(own, 'dueDate'))
  const local = due ? (wallClock(due, zone) ?? wallClock(due)) : null
  const time = textOf(own, 'dueDateUIOption')?.trim() === 'date_time' ? local?.time : undefined
  const completed = done ? dayOf(textOf(own, 'statusUpdated')?.trim()) : null
  const remind: Remind[] = []
  for (const reminder of elements(inner, 'reminder')) {
    const at = momentOf(textOf(reminder.inner, 'reminderDate'))
    const shown = at ? wallClock(at, zoneIn(reminder.inner) ?? zone) : null
    if (shown) remind.push({ at: shown.day, time: shown.time })
  }
  const line = taskLine({
    text: plainTaskWords((textOf(own, 'title') ?? '').replace(/\s+/g, ' ').trim()),
    status: done ? 'x' : ' ',
    done,
    cancelled: false,
    remind,
    priority: NO_PRIORITY,
    tags: [],
    dependsOn: [],
    fields: {},
    ...(local ? { start: local.day } : {}),
    ...(time ? { time } : {}),
    ...(time && zone ? { zone } : {}),
    ...(completed ? { completed } : {}),
  })
  return { line, weight: textOf(own, 'sortWeight')?.trim() ?? '' }
}
function zoneIn(xml: string): string | undefined {
  const said = textOf(xml, 'timeZone')?.trim()
  return said === '' ? undefined : said
}
function momentOf(said: string | null): Date | null {
  const found = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(said?.trim() ?? '')
  if (!found) return null
  const [, year, month, day, hour, minute, second] = found
  const moment = new Date(`${year}-${month}-${day}T${hour}:${minute}:${second}Z`)
  return Number.isNaN(moment.getTime()) ? null : moment
}
function withTasks(words: string, order: readonly string[], groups: ReadonlyMap<string, readonly string[]>): string {
  const shown = new Set<string>()
  const placed = words.replace(new RegExp(`${PLACE}(\\d+)${PLACE}`, 'g'), (_whole, at: string) => {
    const group = order[Number(at)] ?? ''
    shown.add(group)
    return (groups.get(group) ?? []).join('\n')
  })
  const rest = [...groups].filter(([group]) => !shown.has(group)).flatMap(([, lines]) => lines)
  if (!rest.length) return placed
  return `${placed.trimEnd()}${placed.trim() ? '\n\n' : ''}${rest.join('\n')}`
}
const VOID = /^(area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)$/i
const LISTS = new Set(['UL', 'OL'])
const WRAPS = new Set(['EN-TODO', 'B', 'I', 'U', 'EM', 'STRONG', 'SPAN', 'FONT'])
const isBlank = (node: Node | null): boolean => node?.nodeType === 3 && !node.nodeValue?.trim()
const says = (element: Element, what: RegExp): string | undefined =>
  what.exec(element.getAttribute('style') ?? '')?.[1]?.trim()
function made(page: Element, name: string, attributes: Record<string, string>, ...inside: (Node | string)[]): Element {
  const element = page.ownerDocument.createElement(name)
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value)
  element.append(...inside)
  return element
}
function beforeIt(node: Node): Node | null {
  let before = node.previousSibling
  while (before && isBlank(before)) before = before.previousSibling
  return before
}
function withoutLastBreaks(element: Element): void {
  while (isBlank(element.lastChild) || element.lastChild?.nodeName === 'BR') element.lastChild?.remove()
}
interface Body {
  html: string
  order: string[]
  encrypted: number
  missing: number
}
function withoutEvernote(
  enml: string,
  attachments: ReadonlyMap<string, Attachment>,
  groups: ReadonlyMap<string, readonly string[]>,
  inFolder: boolean,
): Body {
  const page = pageOf(
    enml.replace(/<([A-Za-z][\w:.-]*)((?:"[^"]*"|'[^']*'|[^"'<>])*)\/>/g, (whole, name: string, said: string) =>
      VOID.test(name) ? whole : `<${name}${said}></${name}>`,
    ),
  )
  const secrets = page.querySelectorAll('en-crypt')
  for (const secret of secrets) secret.replaceWith('…')
  for (const block of page.querySelectorAll('div')) {
    if (page.contains(block) && says(block, /(-en-codeblock:\s*true)/i)) asCode(page, block)
  }
  nestLists(page)
  placeBoxes(page)
  const order: string[] = []
  for (const place of page.querySelectorAll('div')) {
    if (!says(place, /(--en-task-group:\s*true)/i)) continue
    const group = says(place, /--en-id:\s*([^;]+)/i) ?? ''
    if (!groups.has(group) || order.includes(group)) continue
    place.before(made(page, 'div', {}, `${PLACE}${order.length}${PLACE}`))
    order.push(group)
  }
  const pointAt = (attachment: Attachment, type: string): Element => {
    const address = `${inFolder ? '../' : ''}${encodeTarget(attachment.path)}`
    if (type.startsWith('image/')) return made(page, 'img', { src: address, alt: '' })
    return made(page, 'a', { href: address }, attachment.path.split('/').pop() ?? attachment.path)
  }
  const loose = new Map(attachments)
  let missing = 0
  for (const media of page.querySelectorAll('en-media')) {
    const hash = media.getAttribute('hash')?.trim().toLowerCase() ?? ''
    const attachment = attachments.get(hash)
    const type = (media.getAttribute('type') ?? '').toLowerCase()
    const shown = attachment ? [pointAt(attachment, type || attachment.mime)] : []
    media.replaceWith(...shown, ...media.childNodes)
    if (!attachment) missing += 1
    loose.delete(hash)
  }
  for (const attachment of loose.values()) page.append(made(page, 'div', {}, pointAt(attachment, attachment.mime)))
  return { html: page.innerHTML, order, encrypted: secrets.length, missing }
}
function asCode(page: Element, block: Element): void {
  for (const line of block.querySelectorAll('div')) {
    if (isBlank(line.nextSibling)) line.nextSibling?.remove()
    if (!line.lastChild || line.lastChild.nodeName === 'DIV') continue
    if (line.lastChild.nodeName === 'BR') line.lastChild.remove()
    line.append('\n')
  }
  for (const line of block.querySelectorAll('br')) line.replaceWith('\n')
  const words = block.textContent.replace(/\u00A0/g, ' ').replace(/^\n+|\n+$/g, '')
  block.replaceWith(made(page, 'pre', {}, made(page, 'code', {}, words)))
}
function nestLists(page: Element): void {
  for (const list of page.querySelectorAll('ul, ol')) {
    if (!LISTS.has(list.parentElement?.nodeName ?? '')) continue
    const item = beforeIt(list)
    if (item?.nodeName === 'LI') item.appendChild(list)
  }
}
function placeBoxes(page: Element): void {
  const box = (checked: boolean): Element =>
    made(page, 'input', { type: 'checkbox', ...(checked ? { checked: '' } : {}) })
  for (const item of page.querySelectorAll('li')) {
    const line = item.firstElementChild
    if (line?.nodeName === 'DIV' && !beforeIt(line) && !line.querySelector('div')) {
      withoutLastBreaks(line)
      line.replaceWith(...line.childNodes)
    }
    const checked = says(item, /--en-checked:\s*(true|false)/i)
    if (checked) item.prepend(box(checked.toLowerCase() === 'true'))
  }
  for (const todo of page.querySelectorAll('en-todo')) {
    const checked = todo.getAttribute('checked')?.toLowerCase() === 'true'
    let first: Node | null = todo
    while (first && WRAPS.has(first.nodeName) && !beforeIt(first)) first = first.parentNode
    if (first?.nodeName === 'LI') {
      todo.replaceWith(...todo.childNodes)
      ;(first as Element).prepend(box(checked))
    } else if (first?.nodeName === 'DIV') {
      const line = first as Element
      todo.replaceWith(...todo.childNodes)
      withoutLastBreaks(line)
      const item = made(page, 'li', {}, box(checked), ...line.childNodes)
      const list = beforeIt(line)
      if (list?.nodeName === 'UL') {
        list.appendChild(item)
        line.remove()
      } else line.replaceWith(made(page, 'ul', {}, item))
    } else todo.replaceWith(checked ? '[x] ' : '[ ] ', ...todo.childNodes)
  }
}
