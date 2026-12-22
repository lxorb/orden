import { Hono } from 'hono'
import { NOT_AN_OBJECT } from './refused'
import { objectBody, objectIn } from './body'
import { byteLength } from './crypto'
import { keyState } from './ai-key'
import type { Env, Variables } from './types'
import { KEEP_DAYS } from './versions'
import { REMIND_BEFORE } from './push/reminders'
import { isHours } from '@orden/chats/notify'
import { lookWrong } from '@orden/sync-core'
import { askHub } from './hub/reach'

type Check = (value: unknown) => string | null
const ATTACHMENT_FOLDERS = ['space', 'note', 'named']
const PRESETS = ['default', 'notion', 'obsidian', 'vscode', 'vim', 'custom']
function wordOf(name: string, allowed: readonly string[]): Check {
  return (value) =>
    typeof value === 'string' && allowed.includes(value) ? null : `${name} must be one of ${allowed.join(', ')}`
}
function switched(name: string): Check {
  return (value) => (typeof value === 'boolean' ? null : `${name} must be true or false`)
}
const RECOVERY_MINUTES = [0, 1, 5, 15]
const RECOVERY_DAYS = [1, 7, 30]
const CONFLICT_RULES = ['both', 'newest', 'ask']
const LINK_FORMATS = ['wikilink', 'shortest', 'relative', 'absolute']
const PROPERTIES_MODES = ['properties', 'source', 'hidden']
function oneOf(name: string, allowed: readonly number[]): Check {
  return (value) =>
    typeof value === 'number' && allowed.includes(value) ? null : `${name} must be one of ${allowed.join(', ')}`
}
const WEEK_STARTS = [0, 1, 6]
const KNOWN: Record<string, Check> = {
  mobileSeen: switched('mobileSeen'),
  vim: (value) => (typeof value === 'boolean' ? null : 'vim must be true or false'),
  attachments: (value) =>
    typeof value === 'string' && ATTACHMENT_FOLDERS.includes(value)
      ? null
      : `attachments must be one of ${ATTACHMENT_FOLDERS.join(', ')}`,
  preset: (value) =>
    typeof value === 'string' && PRESETS.includes(value) ? null : `preset must be one of ${PRESETS.join(', ')}`,
  shortcuts: shortcutMap,
  toolbar: buttonList,
  hiddenKinds: kindList,
  archivedSpaces: spaceList,
  recoveryEvery: oneOf('recoveryEvery', RECOVERY_MINUTES),
  recoveryDays: oneOf('recoveryDays', RECOVERY_DAYS),
  keepVersions: oneOf('keepVersions', KEEP_DAYS),
  conflicts: wordOf('conflicts', CONFLICT_RULES),
  remindBefore: oneOf('remindBefore', REMIND_BEFORE),
  weekStart: (value) => (value === null ? null : oneOf('weekStart', WEEK_STARTS)(value)),
  highlightTone: (value) =>
    value === null || (typeof value === 'number' && Number.isInteger(value) && value >= 0)
      ? null
      : 'highlightTone must be a whole number or null',
  linkFormat: wordOf('linkFormat', LINK_FORMATS),
  properties: wordOf('properties', PROPERTIES_MODES),
  chatHours: (value) =>
    value === null || isHours(value) ? null : 'chatHours must be days of the week and two minutes of the day, or null',
  chatPreviews: switched('chatPreviews'),
  chatSound: switched('chatSound'),
  quietMarks: switched('quietMarks'),
  confirmMove: switched('confirmMove'),
  confirmCopy: switched('confirmCopy'),
  confirmDelete: switched('confirmDelete'),
  confirmArchive: switched('confirmArchive'),
  confirmRestore: switched('confirmRestore'),
  tourSeen: switched('tourSeen'),
  developer: switched('developer'),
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
  if (Array.isArray(value)) return value.some(holdsSecret)
  if (typeof value !== 'object' || value === null) return false
  return Object.entries(value).some(([name, one]) => SECRET_KEYS.has(name) || holdsSecret(one))
}
function openCodeConfig(value: unknown): string | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return 'opencode must be an object'
  if (holdsSecret(value)) return 'opencode holds no keys, tokens or headers'
  return byteLength(JSON.stringify(value)) > MOST_BYTES ? `opencode holds at most ${MOST_BYTES} bytes` : null
}
const MOST_SHORTCUTS = 200
const LONGEST_ID = 64
const LONGEST_KEY = 40
const MOST_BYTES = 8 * 1024
const MODIFIERS = new Set(['mod', 'cmd', 'meta', 'm', 'ctrl', 'control', 'c', 'alt', 'a', 'option', 'shift', 's'])
function isCombination(value: string): boolean {
  if (!value || value.length > LONGEST_KEY) return false
  if (/\s/.test(value) || /\p{Cc}/u.test(value)) return false
  const parts = value.split(/-(?!$)/)
  const key = parts.at(-1)
  if (!key || key.length > 16) return false
  return parts.slice(0, -1).every((modifier) => MODIFIERS.has(modifier.toLowerCase()))
}
const ID = /^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)*$/
const MOST_BUTTONS = 24
function buttonList(value: unknown): string | null {
  if (value === null) return null
  if (!Array.isArray(value)) return 'toolbar must be a list of command ids or null'
  if (value.length > MOST_BUTTONS) return `toolbar holds at most ${MOST_BUTTONS} commands`
  const seen = new Set<string>()
  for (const id of value as unknown[]) {
    if (typeof id !== 'string' || id.length > LONGEST_ID || !ID.test(id)) {
      return `${String(id)} is not a command id`
    }
    if (seen.has(id)) return `${id} is on the toolbar twice`
    seen.add(id)
  }
  return null
}
const MOST_KINDS = 32
const KIND = /^[a-z][a-z-]{0,23}$/
function kindList(value: unknown): string | null {
  if (value === null) return null
  if (!Array.isArray(value)) return 'hiddenKinds must be a list of kinds or null'
  if (value.length > MOST_KINDS) return `hiddenKinds holds at most ${MOST_KINDS} kinds`
  const seen = new Set<string>()
  for (const kind of value as unknown[]) {
    if (typeof kind !== 'string' || !KIND.test(kind)) return `${String(kind)} is not a kind`
    if (seen.has(kind)) return `${kind} is in hiddenKinds twice`
    seen.add(kind)
  }
  return null
}
const MOST_ARCHIVED_SPACES = 100
const SPACE_ID = /^[A-Za-z0-9_-]{1,64}$/
function spaceList(value: unknown): string | null {
  if (!Array.isArray(value)) return 'archivedSpaces must be a list of space ids'
  if (value.length > MOST_ARCHIVED_SPACES) {
    return `archivedSpaces holds at most ${MOST_ARCHIVED_SPACES} spaces`
  }
  const seen = new Set<string>()
  for (const id of value as unknown[]) {
    if (typeof id !== 'string' || !SPACE_ID.test(id)) return `${String(id)} is not a space id`
    if (seen.has(id)) return `${id} is in archivedSpaces twice`
    seen.add(id)
  }
  return null
}
function shortcutMap(value: unknown): string | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return 'shortcuts must be an object'
  const entries = Object.entries(value as Record<string, unknown>)
  if (entries.length > MOST_SHORTCUTS) return `shortcuts holds at most ${MOST_SHORTCUTS} keys`
  for (const [id, key] of entries) {
    if (id.length > LONGEST_ID || !ID.test(id)) return `${id} is not a shortcut id`
    if (key === null) continue
    if (typeof key !== 'string' || !isCombination(key)) return `${id} is not set to a key combination`
  }
  return null
}
type AccountSettings = Record<string, unknown>
async function settingsOf(env: Env, userId: string): Promise<AccountSettings> {
  const row = await env.DB.prepare('select settings from users where id = ?').bind(userId).first<{ settings: string }>()
  return parse(row?.settings)
}
function parse(raw: string | undefined): AccountSettings {
  const held = objectIn(raw) ?? {}
  return Object.fromEntries(Object.entries(held).filter(([name]) => !RETIRED.has(name)))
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
  const body = Object.fromEntries(Object.entries(sent).filter(([name]) => !RETIRED.has(name)))
  for (const [name, value] of Object.entries(body)) {
    const check = Object.hasOwn(KNOWN, name) ? KNOWN[name] : undefined
    if (!check) return context.json({ error: `unknown setting ${name.slice(0, NAMED)}` }, 400)
    const wrong = check(value)
    if (wrong) return context.json({ error: wrong }, 400)
  }
  const merged = { ...(await settingsOf(context.env, user.id)), ...body }
  const written = JSON.stringify({ ...merged, look: undefined })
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
