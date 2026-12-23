import { account, SETTINGS_HEARD } from './account.svelte'
import { heardSettings } from './account-owed'
import { type By, request } from './client'
import type { AccountSettings, KeyState } from './routes'
import { isRecord, amend } from '../../platform/src/api'

const ordered = (_: string, one: unknown) =>
  isRecord(one) ? Object.fromEntries(Object.entries(one).sort(([a], [b]) => a.localeCompare(b))) : one
const textOf = (value: unknown): string | undefined => JSON.stringify(value, ordered)
function joined(mine: unknown[], base: unknown[], theirs: unknown[]) {
  const ours = mine.map(textOf)
  const was = base.map(textOf)
  const held = theirs.map(textOf)
  return [
    ...theirs.filter((_, at) => !was.includes(held[at]) || ours.includes(held[at])),
    ...mine.filter((_, at) => !was.includes(ours[at]) && !held.includes(ours[at])),
  ]
}
function merged(mine: unknown, base: unknown, theirs: unknown): unknown {
  if (textOf(mine) === textOf(base)) return theirs
  if (isRecord(mine) && isRecord(base) && isRecord(theirs)) {
    const changed = [...Object.keys(base), ...Object.keys(mine)].filter(
      (key) => textOf(mine[key]) !== textOf(base[key]),
    )
    return Object.fromEntries([
      ...Object.entries(theirs).filter(([key]) => !changed.includes(key)),
      ...Object.entries(mine).filter(([key]) => changed.includes(key)),
    ])
  }
  if (Array.isArray(mine) && Array.isArray(base) && Array.isArray(theirs)) return joined(mine, base, theirs)
  return mine
}

function heard(settings: AccountSettings): void {
  const who = account.user?.id
  if (who) amend(SETTINGS_HEARD, () => ({ who, settings }))
}

type Name = keyof AccountSettings
const said = (value: unknown) => JSON.stringify(value)
const shaped = (value: unknown) => Array.isArray(value) || isRecord(value)
export function settingMerged(name: Name, base: unknown, mine: unknown, theirs: unknown): unknown {
  const read = (value: unknown) => (name === 'hiddenKinds' && value === null ? [] : value)
  const [was, now, held] = [read(base), read(mine), read(theirs)]
  if (said(held) === said(was)) return mine
  const empty = Array.isArray(now) ? [] : isRecord(now) ? {} : undefined
  return merged(now, was ?? empty, held ?? empty)
}
export async function readSettings(token: By): Promise<{ settings: AccountSettings; key?: KeyState }> {
  const answer = await request<{ settings: AccountSettings; key?: KeyState }>('/v1/settings', { token })
  heard(answer.settings)
  return answer
}
export async function saveSettings(
  token: By,
  patch: AccountSettings,
  base: AccountSettings | undefined = heardSettings(),
): Promise<{ settings: AccountSettings }> {
  const was = (name: Name): unknown => base?.[name]
  const changed = (Object.keys(patch) as Name[]).filter((name) => !base || said(patch[name]) !== said(was(name)))
  if (!changed.length) return { settings: heardSettings() ?? base ?? {} }
  let sending: Record<string, unknown> = Object.fromEntries(changed.map((name) => [name, patch[name]]))
  let theirs: AccountSettings | null = null
  if (changed.some((name) => shaped(patch[name]) || shaped(was(name)))) {
    const held = (await readSettings(token)).settings
    theirs = held
    sending = Object.fromEntries(
      changed
        .map((name) => [name, settingMerged(name, was(name), patch[name], held[name])] as const)
        .filter(([name, value]) => said(value) !== said(held[name])),
    )
  }
  if (!Object.keys(sending).length) return { settings: theirs ?? heardSettings() ?? base ?? {} }
  const answer = await request<{ settings: AccountSettings }>('/v1/settings', {
    method: 'PATCH',
    token,
    body: sending,
  })
  heard(answer.settings)
  return answer
}
