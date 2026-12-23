import { Hono } from 'hono'
import { NOT_AN_OBJECT } from './refused'
import { isObject, objectBody, objectIn } from './body'
import { byteLength } from './crypto'
import { keyState } from './ai-key'
import type { Env, Variables } from './types'
import { KEEP_DAYS } from './versions'
import { REMIND_BEFORE } from './push/reminders'
import { isHours } from '@orden/chats/notify'
import { lookWrong } from '@orden/sync-core'
import { askHub } from './hub/reach'

type Check = (value: unknown, name: string) => string | null
const switched: Check = (value, name) => (typeof value === 'boolean' ? null : `${name} must be true or false`)
function oneOf(...allowed: readonly (string | number)[]): Check {
  return (value, name) => (allowed.some((one) => one === value) ? null : `${name} must be one of ${allowed.join(', ')}`)
}
const orNull =
  (check: Check): Check =>
  (value, name) =>
    value === null ? null : check(value, name)
function listOf(things: string, thing: string, most: number, held: string, twice: string, form: RegExp): Check {
  return (value, name) => {
    if (!Array.isArray(value)) return `${name} must be a list of ${things}`
    if (value.length > most) return `${name} holds at most ${most} ${held}`
    const seen = new Set<unknown>()
    for (const one of value as unknown[]) {
      if (typeof one !== 'string' || !form.test(one)) return `${String(one)} is not a ${thing}`
      if (seen.has(one)) return `${one} is ${twice} twice`
      seen.add(one)
    }
    return null
  }
}
const COMMAND = /^(?=.{1,64}$)[a-z][a-z0-9]*(?:[.-][a-z0-9]+)*$/
const KNOWN: Record<string, Check> = {
  mobileSeen: switched,
  vim: switched,
  attachments: oneOf('space', 'note', 'named'),
  preset: oneOf('default', 'notion', 'obsidian', 'vscode', 'vim', 'custom'),
  shortcuts: shortcutMap,
  toolbar: orNull(listOf('command ids or null', 'command id', 24, 'commands', 'on the toolbar', COMMAND)),
  hiddenKinds: orNull(listOf('kinds or null', 'kind', 32, 'kinds', 'in hiddenKinds', /^[a-z][a-z-]{0,23}$/)),
  archivedSpaces: listOf('space ids', 'space id', 100, 'spaces', 'in archivedSpaces', /^[A-Za-z0-9_-]{1,64}$/),
  recoveryEvery: oneOf(0, 1, 5, 15),
  recoveryDays: oneOf(1, 7, 30),
  keepVersions: oneOf(...KEEP_DAYS),
  conflicts: oneOf('both', 'newest', 'ask'),
  remindBefore: oneOf(...REMIND_BEFORE),
  weekStart: orNull(oneOf(0, 1, 6)),
  highlightTone: orNull((value) =>
    Number.isInteger(value) && (value as number) >= 0 ? null : 'highlightTone must be a whole number or null',
  ),
  linkFormat: oneOf('wikilink', 'shortest', 'relative', 'absolute'),
  properties: oneOf('properties', 'source', 'hidden'),
  chatHours: orNull((value) =>
    isHours(value) ? null : 'chatHours must be days of the week and two minutes of the day, or null',
  ),
  chatPreviews: switched,
  chatSound: switched,
  quietMarks: switched,
  confirmMove: switched,
  confirmCopy: switched,
  confirmDelete: switched,
  confirmArchive: switched,
  confirmRestore: switched,
  tourSeen: switched,
  developer: switched,
  look: lookWrong,
  opencode: openCodeConfig,
}
const RETIRED: ReadonlySet<string> = new Set([
  'spellWords',
  'pull',
  'undatedInToday',
  'glassesBreak',
  'glassesLineNumbers',
  'glassesPageNumber',
  'glassesVoice',
  'glassesCompaction',
  'glassesScroll',
  'glassesMarks',
  'glassesWords',
  'glassesSeen',
  'glassesModel',
  'glassesEffort',
  'ligatures',
  'silent',
  'canvasTurns',
  'canvasTurnSnaps',
  'chatKeywords',
  'hardBreaks',
])
const SECRET_KEYS = new Set(['apiKey', 'headers', 'key', 'token', 'password'])
function holdsSecret(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return false
  return Object.entries(value).some(([name, one]) => SECRET_KEYS.has(name) || holdsSecret(one))
}
function openCodeConfig(value: unknown): string | null {
  if (!isObject(value)) return 'opencode must be an object'
  if (holdsSecret(value)) return 'opencode holds no keys, tokens or headers'
  return byteLength(JSON.stringify(value)) > MOST_BYTES ? `opencode holds at most ${MOST_BYTES} bytes` : null
}
const MOST_SHORTCUTS = 200
const LONGEST_KEY = 40
const MOST_BYTES = 8 * 1024
const MODIFIERS = new Set(['mod', 'cmd', 'meta', 'm', 'ctrl', 'control', 'c', 'alt', 'a', 'option', 'shift', 's'])
function isCombination(value: string): boolean {
  if (value.length > LONGEST_KEY || /\s|\p{Cc}/u.test(value)) return false
  const parts = value.split(/-(?!$)/)
  const key = parts.pop()
  return !!key && key.length <= 16 && parts.every((modifier) => MODIFIERS.has(modifier.toLowerCase()))
}
function shortcutMap(value: unknown): string | null {
  if (!isObject(value)) return 'shortcuts must be an object'
  const entries = Object.entries(value)
  if (entries.length > MOST_SHORTCUTS) return `shortcuts holds at most ${MOST_SHORTCUTS} keys`
  for (const [id, key] of entries) {
    if (!COMMAND.test(id)) return `${id} is not a shortcut id`
    if (key !== null && (typeof key !== 'string' || !isCombination(key))) return `${id} is not set to a key combination`
  }
  return null
}
const current = (held: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(held).filter(([name]) => !RETIRED.has(name)))
async function settingsOf(env: Env, userId: string): Promise<Record<string, unknown>> {
  const row = await env.DB.prepare('select settings from users where id = ?').bind(userId).first<{ settings: string }>()
  return current(objectIn(row?.settings) ?? {})
}
export async function shownWords(env: Env, userId: string): Promise<string[]> {
  const hidden = (await settingsOf(env, userId)).hiddenKinds
  return Array.isArray(hidden) ? hidden.filter((one): one is string => typeof one === 'string') : []
}
export const settings = new Hono<{ Bindings: Env; Variables: Variables }>()
settings.get('/', async (context) => {
  const user = context.get('user')
  return context.json({
    settings: await settingsOf(context.env, user.id),
    key: await keyState(context.env, user.id),
  })
})
const NAMED = 64
settings.patch('/', async (context) => {
  const user = context.get('user')
  const sent = await objectBody(context)
  if (!sent) return context.json({ error: NOT_AN_OBJECT }, 400)
  const body = current(sent)
  for (const [name, value] of Object.entries(body)) {
    const check = Object.hasOwn(KNOWN, name) ? KNOWN[name] : undefined
    const wrong = check ? check(value, name) : `unknown setting ${name.slice(0, NAMED)}`
    if (wrong) return context.json({ error: wrong }, 400)
  }
  const written = JSON.stringify({ ...(await settingsOf(context.env, user.id)), ...body, look: undefined })
  if (byteLength(written) > MOST_BYTES) {
    return context.json({ error: 'that is more settings than an account holds' }, 413)
  }
  const keys = Object.keys(body)
  if (keys.length) {
    const places = keys.map(() => '?, json(?)').join(', ')
    await context.env.DB.prepare(
      `update users set settings = json_set(coalesce(settings, '{}'), ${places}) where id = ?`,
    )
      .bind(...keys.flatMap((name) => [`$."${name}"`, JSON.stringify(body[name])]), user.id)
      .run()
    await askHub(context.env, user.id, 'settings').catch(() => null)
  }
  return context.json({ settings: await settingsOf(context.env, user.id) })
})
