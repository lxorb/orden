import { type NoticeLead, portOf } from '@orden/contracts'
import type { NoticesPressed } from '../../crate/src/api'
import { invoke, isDesktop, oneAtATime, parsed, quietly, retrying, unturned } from '../../platform/src/api'

export interface Notice {
  title: string
  body: string
  tag?: string
  from?: string
  silent?: boolean
  lead?: NoticeLead
  reply?: { placeholder: string; send: string }
}
const up = new Map<string, { shown: Notification; lead: NoticeLead | undefined }>()
export function notify(title: string, body: string, tag?: string, lead?: NoticeLead): void {
  show({ title, body, ...(tag ? { tag } : {}), ...(lead ? { lead } : {}) })
}
export function show(asked: Notice): void {
  const one = { ...asked, title: unturned(asked.title), body: unturned(asked.body) }
  if (isDesktop) {
    shownByTheCrate(one)
    return
  }
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return
  const options: NotificationOptions = {
    body: one.from ? `${one.body}\n${one.from}` : one.body,
    ...(one.tag ? { tag: one.tag } : {}),
    ...(one.silent ? { silent: true } : {}),
  }
  let shown: Notification
  try {
    shown = new Notification(one.title, options)
  } catch (error: unknown) {
    quietly(error)
    return
  }
  shown.onclick = () => {
    window.focus()
    const notices = portOf('notices')
    if (one.lead && notices.ok) notices.value.open(one.lead)
    shown.close()
  }
  if (one.tag) up.set(one.tag, { shown, lead: one.lead })
}
export function askToShow(): void {
  if (isDesktop || typeof Notification === 'undefined') return
  if (Notification.permission === 'default') void Notification.requestPermission()
}
let shows: Promise<unknown> = Promise.resolve()
export function unshow(tag: string): void {
  up.get(tag)?.shown.close()
  up.delete(tag)
  if (isDesktop) void shows.then(() => invoke('notice_clear', { name: plainTag(tag) })).catch(quietly)
}
async function allUp(): Promise<[string, NoticeLead | null | undefined][]> {
  await shows
  if (!isDesktop) return [...up].map(([tag, { lead }]) => [tag, lead])
  return (await invoke('notices_up')).map(({ id, lead }) => [id, parsed(lead) as NoticeLead | null])
}
export async function takeBack(over: (lead: NoticeLead) => boolean): Promise<void> {
  for (const [name, lead] of (await allUp().catch(quietly)) ?? []) if (lead && over(lead)) unshow(name)
}
const LONGEST_TAG = 64
function plainTag(tag: string): string {
  if (tag.length <= LONGEST_TAG && /^[A-Za-z0-9_-]+$/.test(tag)) return tag
  let value = 0xcbf29ce484222325n
  for (const byte of new TextEncoder().encode(tag)) {
    value ^= BigInt(byte)
    value = (value * 0x100000001b3n) & 0xffffffffffffffffn
  }
  return `tag-${value.toString(16).padStart(16, '0')}`
}
function shownByTheCrate({ title, body, tag, from = '', silent = false, lead, reply }: Notice): void {
  const named = plainTag(tag ?? crypto.randomUUID())
  const notice = { title, body, tag: named, from, silent, lead: JSON.stringify(lead ?? null), reply: reply ?? null }
  shows = Promise.all([shows, invoke('notice_show', { notice }).catch(quietly)])
}
async function carriedOut(lead: NoticeLead | null, words: string | undefined, id: string): Promise<boolean> {
  if (!lead || words?.trim() === '') return true
  const notices = portOf('notices')
  if (!notices.ok) return false
  if (words !== undefined) return notices.value.reply(lead, words.trim(), id)
  notices.value.open(lead)
  return true
}
async function taken({ id, lead, text }: NoticesPressed): Promise<boolean> {
  try {
    if (await carriedOut(parsed(lead) as NoticeLead | null, text, id)) await invoke('notice_press_taken', { id })
    return true
  } catch (error: unknown) {
    quietly(error)
    return false
  }
}
const looking = retrying(() => void takePresses())
export const takePresses = oneAtATime(async () => {
  let done = true
  for (const press of (await invoke('notices_pressed').catch(quietly)) ?? []) done = (await taken(press)) && done
  if (done) looking.rest()
  else looking.again()
})
export const hearPresses = async () =>
  (await import('../../windows/src/api')).hearThenTake('orden://notice', takePresses)
