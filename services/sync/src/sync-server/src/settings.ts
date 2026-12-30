import { Hono } from 'hono'
import { NOT_AN_OBJECT } from './refused'
import { isObject, objectBody, objectIn } from './body'
import { keyState } from './ai-key'
import { record } from './failed'
import type { App, Env } from './types'
import { KEEP_DAYS } from './versions'
import { hoursIn } from '@orden/chats/notify'
import { keysIn } from '@orden/contracts'
import { lookIn } from '@orden/sync-core'
import { askHub } from './hub/reach'

type Take = (value: unknown) => string | number | boolean | object | null | undefined
const switched: Take = (value) => (typeof value === 'boolean' ? value : undefined)
const oneOf =
  (...allowed: readonly (string | number)[]): Take =>
  (value) =>
    allowed.find((one) => one === value)
const orNull =
  (take: Take): Take =>
  (value) =>
    value === null ? null : take(value)
const keyMap: Take = (value) => (isObject(value) ? keysIn(value) : undefined)
const MOST_KINDS = 32
const KIND = /^[a-z][a-z-]{0,23}$/
function kindsIn(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined
  const words = value.filter((one): one is string => typeof one === 'string' && KIND.test(one))
  return [...new Set(words)].slice(0, MOST_KINDS)
}
const KEY_SETS = ['default', 'notion', 'obsidian', 'vscode']
const KNOWN: Record<string, Take> = {
  mobileSeen: switched,
  vim: switched,
  attachments: oneOf('space', 'note', 'named'),
  preset: oneOf('vim', 'custom', ...KEY_SETS, ...KEY_SETS.map((one) => `custom-${one}`)),
  shortcuts: keyMap,
  ownShortcuts: keyMap,
  hiddenKinds: orNull(kindsIn),
  archivedSpaces: (value) =>
    Array.isArray(value) ? [...new Set(value.filter((one) => typeof one === 'string'))] : undefined,
  recoveryEvery: oneOf(0, 1, 5, 15),
  recoveryDays: oneOf(1, 7, 30),
  keepVersions: oneOf(...KEEP_DAYS),
  conflicts: oneOf('both', 'newest', 'ask'),
  remindBefore: oneOf(0, 5, 15, 30, 60, -1),
  weekStart: orNull(oneOf(0, 1, 6)),
  highlightTone: orNull((value) =>
    typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : undefined,
  ),
  linkFormat: oneOf('wikilink', 'shortest', 'relative', 'absolute'),
  properties: oneOf('properties', 'source', 'hidden'),
  chatHours: orNull(hoursIn),
  chatPreviews: switched,
  chatSound: switched,
  quietMarks: switched,
  confirmMove: switched,
  confirmCopy: switched,
  confirmDelete: switched,
  confirmArchive: switched,
  confirmRestore: switched,
  tourSeen: switched,
  setupOwed: switched,
  developer: switched,
  look: (value) => lookIn(value) ?? undefined,
}
const known = (name: string) => Object.hasOwn(KNOWN, name)
const taken = (held: Record<string, unknown>): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(held).flatMap(([name, value]) => {
      const one = known(name) ? KNOWN[name]?.(value) : undefined
      return one === undefined ? [] : [[name, one]]
    }),
  )
async function settingsOf(env: Env, userId: string): Promise<Record<string, unknown>> {
  const row = await env.DB.prepare('select settings from users where id = ?').bind(userId).first<{ settings: string }>()
  return taken(objectIn(row?.settings) ?? {})
}
async function theirSpaces(env: Env, userId: string, ids: unknown): Promise<string[]> {
  const { results } = await env.DB.prepare(
    `select named.value as id from json_each(?2) named join spaces s on s.id = named.value
      where (s.deleted = 0 or s.deleted_at > 0)
        and (s.user_id = ?1 or exists (select 1 from space_members m
              where m.space_id = s.id and m.item = '' and m.email = (select email from users where id = ?1)))
      order by named.key`,
  )
    .bind(userId, JSON.stringify(ids))
    .all<{ id: string }>()
  return results.map((one) => one.id)
}
export async function shownWords(env: Env, userId: string): Promise<string[]> {
  return kindsIn((await settingsOf(env, userId)).hiddenKinds) ?? []
}
export const settings = new Hono<App>()
settings.get('/', async (context) => {
  const user = context.get('user')
  return context.json({
    settings: await settingsOf(context.env, user.id),
    key: await keyState(context.env, user.id),
  })
})
const size = (value: unknown) => (value === undefined ? 0 : JSON.stringify(value).length)
settings.patch('/', async (context) => {
  const user = context.get('user')
  const sent = await objectBody(context)
  if (!sent) return context.json({ error: NOT_AN_OBJECT }, 400)
  const body = taken(sent)
  const cut = Object.keys(sent).filter((name) => known(name) && size(body[name]) !== size(sent[name]))
  if (cut.length) record('settings cut to what an account holds', { names: cut.join(' ') })
  if (body.archivedSpaces) body.archivedSpaces = await theirSpaces(context.env, user.id, body.archivedSpaces)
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
