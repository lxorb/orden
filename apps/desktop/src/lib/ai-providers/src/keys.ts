import { invoke, inTurn, isDesktop, keep, log, secrets, storedText } from '../../platform/src/api'
import { added } from './accounts'
import { isKind, isLocal } from './kinds'
import { LOGIN, type SignedIn } from './providers'
import { ai } from './store.svelte'
import { freshName, printIn } from './vault/crypto'
import { without } from './vault/merge'
import { noted } from './vault/removed'
import { at, EARLIER, type Edit, named, nameIn, ownName, type Shelf } from './vault/shelf'

const PATIENCE = 5 * 60_000
const CARRIED = 'orden:keyring-carried'
export async function carryKeys(): Promise<void> {
  if (storedText(CARRIED) !== null) return
  const names = named(await ai.fresh()).filter((name) => (name.includes('/') ? name === EARLIER : !printIn(name)))
  if (names.length) await invoke('secrets_carry', { names })
  keep(CARRIED, 'yes')
}
export async function readKey({ [LOGIN]: name }: SignedIn): Promise<string> {
  return (name ? await readNamed(name) : null) ?? ''
}
export async function hasKey(id: string): Promise<boolean> {
  return !!(await readSecret(id))
}
const moved = new Set<() => void>()
export function keysMoved(listener: () => void): () => void {
  moved.add(listener)
  return () => moved.delete(listener)
}
export async function writeKey(id: string, secret: string): Promise<void> {
  const trimmed = secret.trim()
  if (!trimmed) return forgetKey(id)
  const { owner } = ai
  const { missed, unused } = await placed({ [id]: trimmed }, (shelf, names) =>
    at(shelf, owner, (table, now) => ({
      ...table,
      names: { ...table.names, ...(names[id] ? { [now(id)]: names[id] } : {}) },
      removed: noted(table, 'keys', now(id), false),
    })),
  )
  if (id in missed) throw missed[id] as Error
  if (unused.length) throw new Error('that key could not be saved')
  for (const one of moved) one()
}
export async function forgetKey(id: string): Promise<void> {
  const { owner } = ai
  await placed({}, (shelf) =>
    at(shelf, owner, (table, now) => ({
      ...table,
      names: without(table.names, [now(id)]),
      removed: noted(table, 'keys', now(id), true),
    })),
  )
  for (const one of moved) one()
}
export async function forgetCopies(): Promise<void> {
  if (isDesktop) await invoke('secret_copies_forget')
}
export function keepLogin(owner: string, login: string, id?: string): Promise<string> {
  return alone(async () => {
    let its = id ?? ''
    const add: Edit = (table) => {
      const { state, account } = added(table.accounts, 'chatgpt')
      its = account.id
      const logins = { ...table.logins, [its]: login }
      return { ...table, accounts: state, logins, removed: noted(table, 'accounts', its, false) }
    }
    const shelf = await ai.change((now) => (id ? now : at(now, owner, add)))
    if (!named(shelf).includes(login)) throw new Error('stopped')
    await invoke('chatgpt_keep', { name: ownName(login) })
    await swept()
    for (const one of moved) one()
    return its
  })
}
async function forgetNamed(name: string): Promise<void> {
  const home = name.includes('/') && nameIn(name)
  if (!home) return (await secrets()).forgetSecret(name)
  const tool = name.slice(0, name.indexOf('/'))
  if (tool === 'chatgpt') await invoke('chatgpt_sign_out', { name: home })
  else if (isKind(tool) && isLocal(tool)) await invoke('ai_cli_forget', { tool, home })
}
export async function readSecret(id: string): Promise<string | null> {
  const name = ai.names[id]
  return name === undefined ? null : readNamed(name)
}
export async function readNamed(name: string): Promise<string | null> {
  return (await secrets()).readSecret(name)
}
const alone = <T>(work: () => Promise<T>) => inTurn(() => 'orden:ai-keys', work, PATIENCE)
export function placed(
  keys: Record<string, string>,
  make: (shelf: Shelf, names: Record<string, string>, missed: readonly string[]) => Shelf,
): Promise<{ missed: Record<string, unknown>; unused: readonly string[] }> {
  return alone(async () => {
    const names: Record<string, string> = {}
    for (const [id, key] of Object.entries(keys)) names[id] = await freshName(key)
    const missed: Record<string, unknown> = {}
    await ai.change((shelf) => ({ ...shelf, loose: [...shelf.loose, ...Object.values(names)] }))
    for (const [id, name] of Object.entries(names)) {
      await (await secrets()).writeSecret(name, keys[id] ?? '').catch((error: unknown) => {
        missed[id] = error
      })
    }
    const used = named(
      await ai.change((shelf) => {
        const out = Object.keys(names).filter((id) => id in missed || !shelf.loose.includes(names[id] ?? ''))
        return make(shelf, without(names, out), out)
      }),
    )
    await swept()
    return { missed, unused: Object.keys(names).filter((id) => !used.includes(names[id] ?? '')) }
  })
}
export const sweep = () => alone(swept)
async function swept(): Promise<void> {
  try {
    const gone: string[] = []
    for (const name of (await ai.fresh()).loose) {
      await forgetNamed(name).then(
        () => gone.push(name),
        (error: unknown) => {
          log('warn', `ai keys: could not forget a key no account has, so it is tried again: ${String(error)}`)
        },
      )
    }
    await ai.change((shelf) => ({ ...shelf, loose: shelf.loose.filter((name) => !gone.includes(name)) }))
  } catch (error) {
    log('warn', `ai keys: could not look for keys no account has: ${String(error)}`)
  }
}
