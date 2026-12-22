import { untrack } from 'svelte'
import { account, request } from '../../../accounts/src/api'
import { everyInFront, whenQuiet, inTurn, log } from '../../../platform/src/api'
import { isNative, wordSaid } from '../../../platform/src/api'
import { isLocal } from '../providers'
import { forgetCopies, keysMoved, placed, readNamed, sweep } from '../keys'
import { keepMoves } from '../moves'
import { fingerprint, printIn } from './crypto'
import { ai } from '../store.svelte'
import { type Contents, heldBack, only } from './merge'
import { after } from './removed'
import { at, clashes, DEVICE, entered, left, renamedIn, tableOf, taken } from './shelf'
import { Vault, type VaultWorld } from './vault.svelte'

const SETTLE = 800
const EVERY = 5 * 60_000
async function signIns(): Promise<Record<string, string>> {
  const { plans } = await import('../local/status.svelte')
  const seen: Record<string, string> = {}
  for (const one of ai.accounts) {
    const who = isLocal(one.kind)
      ? plans.of(one.id).account
      : one.kind === 'chatgpt'
        ? (plans.chatgpt?.email ?? null)
        : null
    if (who) seen[one.id] = who
  }
  return seen
}
async function whoStayed(after: Contents, moved: Record<string, string>): Promise<Record<string, string>> {
  const who: Record<string, string> = {}
  for (const from of Object.keys(moved)) {
    const one = after.accounts.accounts.find((account) => account.id === from)
    const key = after.keys[from]
    const print = key ? await fingerprint(key) : ''
    if (one) who[from] = `${one.kind}|${one.baseUrl ?? ''}|${print}`
  }
  return who
}
export const world: VaultWorld = {
  account: () => (isNative ? account.whoIsIn() : undefined),
  call: (path, method, body) =>
    request(path, {
      ...(method ? { method } : {}),
      ...(body === undefined ? {} : { body }),
      ...(account.token ? { token: account.token } : {}),
    }),
  alone: (work) => inTurn(() => 'orden:ai-vault', work, EVERY),
  sweep,
  async enter(who) {
    const { owner } = await ai.fresh()
    if (owner !== who && owner !== DEVICE) await world.leave(owner, false)
    if (owner === who) return
    const moves = await clashes(await ai.fresh(), who)
    keepMoves(moves)
    await ai.change((shelf) => entered(shelf, who, moves))
  },
  async leave(who, keep) {
    const shelf = await ai.fresh()
    const user = who ?? shelf.owner
    if (user === DEVICE || !(user in shelf.tables)) return
    await ai.change((now) => left(now, user, keep))
    await sweep()
    if (keep) return
    await forgetCopies().catch((error: unknown) => {
      log('warn', `ai vault: could not forget the copies of a damaged keyring file: ${String(error)}`)
    })
  },
  async local(who) {
    const shelf = await ai.fresh()
    if (shelf.owner !== who) throw new Error('the AI accounts shown here are not those of the account')
    const table = tableOf(shelf)
    const keys: Record<string, string> = {}
    const unread: string[] = []
    for (const [id, name] of Object.entries(table.names)) {
      const key = await readNamed(name).catch((error: unknown) => {
        unread.push(id)
        log('warn', `ai vault: could not read the key of ${id}, so it is left as it is: ${String(error)}`)
      })
      if (key) keys[id] = key
    }
    return { accounts: table.accounts, keys, seen: await signIns(), unread, table }
  },
  async take(who, to, before, moves, marks) {
    const was = renamedIn(before.table, moves)
    const had = Object.fromEntries(Object.entries(before.keys).map(([id, key]) => [moves[id] ?? id, key]))
    const stays = (id: string, key: string) => had[id] === key && !!printIn(was.names[id] ?? '')
    const fresh = only(to.keys, (id, key) => !stays(id, key) && !before.unread.includes(id))
    keepMoves(moves, Date.now(), await whoStayed(to, moves))
    const { missed } = await placed(fresh, (shelf, names, missed) => {
      if (shelf.owner !== who) return shelf
      const out = [...before.unread, ...missed]
      const held = heldBack(to.accounts, was.accounts, was.accounts, out)
      const stay = only(was.names, (id) => id in to.keys || out.includes(id))
      return at(shelf, who, (now) => ({
        ...taken(now, before.table, held, { ...stay, ...names }, moves),
        ...marks(now, out),
      }))
    })
    for (const [id, error] of Object.entries(missed)) {
      log('warn', `ai vault: could not keep the key of ${id}: ${String(error)}`)
    }
  },
  async sent(who, write, gone) {
    await ai.change((shelf) =>
      at(shelf, who, (now) =>
        now.sent?.write === write
          ? { ...now, base: now.sent.base, sent: null, removed: after(now.removed, gone) }
          : now,
      ),
    )
  },
}
export const vault = new Vault(world)
account.forgetWithSession((kept, _, user) => void vault.left(user, kept))
let started = false
export function startVault(): void {
  if (started) return
  started = true
  const soon = whenQuiet(() => void vault.refresh(), SETTLE)
  ai.onLocalChange(soon)
  keysMoved(soon)
  void import('../../../sync-client/src/api')
    .then(({ hub }) => {
      hub.on('ai', () => void vault.refresh())
      hub.opened(() => void vault.refresh())
    })
    .catch((error: unknown) => log('warn', `ai vault: could not hear the sync hub: ${String(error)}`))
  everyInFront(
    () => void vault.refresh(),
    EVERY,
    () => vault.owed,
  )
  void wordSaid().then(() => vault.refresh())
  if (typeof window !== 'undefined') {
    window.addEventListener('focus', () => void vault.refresh())
  }
  $effect.root(() => {
    $effect(() => {
      const who = account.user?.id ?? null
      untrack(() => {
        if (who) void vault.refresh()
        else vault.signedOut()
      })
    })
  })
}
