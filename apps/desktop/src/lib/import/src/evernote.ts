import { md5 } from '@noble/hashes/legacy.js'
import { bytesToHex } from '@noble/hashes/utils.js'
import { grouped } from '../../link-index/src/api'
import { fromBase64, MIME_TYPES, nameOf, tried } from '../../platform/src/api'
import { taskLine } from '@orden/markdown/task-edits'
import { NO_PRIORITY, plainTaskWords } from '@orden/markdown/task-line'
import { dayOf, instantOf, noteText, wallClock } from './meta'
import { Names, safeName, titleFrom } from './names'
import type { ImportPlan, Planned } from './plan'
import { endedWith } from '@orden/markdown/disk-names'
import { encodeTarget } from '@orden/markdown/links'
import type { Source } from './sources'
import { element, elements, plainText, textOf, textsOf } from './xml'
import { lostLine, missingLine } from './counted'
import { given, oneLine } from './said'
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
  const skipped: string[] = []
  let encrypted = 0
  let reminders = 0
  let missing = 0
  let links = 0
  const stored = new Map<string, string>()
  const perNotebook = sources.length > 1
  for (const source of sources) {
    const xml = await source.text()
    const notebook = perNotebook ? safeName(nameOf(source.path).replace(/\.enex$/i, '')) : ''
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
        const mime = said(resource.inner, 'mime').toLowerCase()
        const hash = bytesToHex(md5(bytes))
        let path = stored.get(hash)
        if (!path) {
          path = names.free(`${ASSETS}/${fileName(said(resource.inner, 'file-name'), mime, hash)}`)
          stored.set(hash, path)
          written.push({ kind: 'file', path, bytes: () => Promise.resolve(bytes) })
        }
        attachments.set(hash, { path, mime })
      }
      const groups = tasksOf(note.inner)
      const body = withoutEvernote(content, attachments, groups, !!notebook)
      encrypted += body.encrypted
      links += body.links
      missing += Math.max(unreadable, body.missing)
      const attributes = element(note.inner, 'note-attributes')?.inner ?? ''
      if (hadReminder(attributes)) reminders += 1
      const words = withTasks(pageMarkdown(body.html), body.order, groups)
      const named = said(note.inner, 'title')
      const title = (named ? safeName(named) : titleFrom(words)) ?? 'Untitled'
      const path = names.free(`${notebook ? `${notebook}/` : ''}${title}.md`)
      const meta = {
        tags: textsOf(note.inner, 'tag'),
        date: dayOf(said(note.inner, 'created')),
        updated: dayOf(said(note.inner, 'updated')),
        extra: [
          ['source', said(attributes, 'source-url')],
          ['author', said(attributes, 'author')],
        ] as const,
      }
      written.push({ kind: 'note', path, text: noteText(title, words, meta) })
    }
  }
  return {
    format: 'evernote',
    files: written,
    lost: [
      ...lostLine(
        encrypted,
        'passage is encrypted, and nothing can read it',
        'passages are encrypted, and nothing can read them',
        ' without Evernote',
      ),
      ...lostLine(reminders, 'note', 'notes', ' had a reminder, which the export does not carry'),
      ...lostLine(links, 'link to another note still leads', 'links to other notes still lead', ' into Evernote'),
      ...missingLine(missing),
    ],
    skipped,
  }
}
const said = (xml: string, name: string): string => textOf(xml, name)?.trim() ?? ''
const bytesOf = (inner: string): Uint8Array | null => tried(() => fromBase64(plainText(inner)))
const hadReminder = (attributes: string): boolean =>
  said(attributes, 'reminder-time') !== '' || !/^0*$/.test(said(attributes, 'reminder-order'))
function fileName(whole: string, mime: string, hash: string): string {
  const own = /^(?:[A-Za-z]:)?[\\/]/.test(whole) ? nameOf(whole) : whole
  const named = own ? safeName(own) : ''
  if (named && /\.[A-Za-z0-9]*[A-Za-z][A-Za-z0-9]*$/.test(named)) return named
  const subtype = mime.split('/')[1]?.replace(/^x-/, '') ?? ''
  const extension = EXTENSIONS[mime] ?? (/^[a-z0-9]{1,8}$/.test(subtype) ? subtype : 'bin')
  return endedWith(named || hash.slice(0, 16), `.${extension}`)
}
const PLACE = '\uE001'
function tasksOf(note: string): Map<string, string[]> {
  const groups = grouped(elements(note, 'task'), ({ inner }) => [said(inner, 'taskGroupNoteLevelID')])
  const weight = (task: { inner: string }) => said(ownPart(task.inner), 'sortWeight')
  const sorted = (tasks: { inner: string }[]) =>
    tasks.sort((one, other) => Number(weight(one) > weight(other)) - Number(weight(one) < weight(other)))
  return new Map([...groups].map(([group, tasks]) => [group, sorted(tasks).map(({ inner }) => taskOf(inner))]))
}
const ownPart = (task: string): string => task.replace(/<reminder\b[\s\S]*?<\/reminder>/gi, '')
function taskOf(inner: string): string {
  const own = ownPart(inner)
  const zone = said(own, 'timeZone')
  const done = said(own, 'taskStatus').toLowerCase() === 'completed'
  const due = localIn(own, 'dueDate', zone)
  const time = due && said(own, 'dueDateUIOption') === 'date_time' ? due.time : null
  return taskLine({
    text: plainTaskWords(oneLine(textOf(own, 'title'))),
    status: done ? 'x' : ' ',
    done,
    cancelled: false,
    remind: elements(inner, 'reminder').flatMap((one) => {
      const at = localIn(one.inner, 'reminderDate', said(one.inner, 'timeZone') || zone)
      return at ? [{ at: at.day, time: at.time }] : []
    }),
    priority: NO_PRIORITY,
    tags: [],
    dependsOn: [],
    fields: {},
    ...given({
      start: due?.day,
      time,
      zone: time && zone,
      completed: done ? dayOf(said(own, 'statusUpdated')) : null,
    }),
  })
}
function localIn(xml: string, name: string, zone: string): { day: string; time: string } | null {
  const moment = instantOf(said(xml, name))
  return moment === null ? null : (wallClock(moment, zone) ?? wallClock(moment))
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
  links: number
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
    return made(page, 'a', { href: address }, nameOf(attachment.path))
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
  const links = page.querySelectorAll('a[href^="evernote:"]').length
  return { html: page.innerHTML, order, encrypted: secrets.length, links, missing }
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
