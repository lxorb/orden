import { newKey } from '@orden/pass/crypto'
import { openVault, sealItem, sealVault, unwrapVaultKey, wrapVaultKey } from '@orden/pass/keys'
import { recordIn } from '@orden/pass/shape'
import type { Signer } from '@orden/pass/sign'
import {
  acceptedOf,
  type CheckedSignPub,
  handoverTo,
  invitedOwnerOf,
  isProven,
  isVouched,
  keyProofOf,
  pinnedOwnerOf,
  vouchFor,
} from '@orden/pass/trust'
import type { Role, VaultMeta } from '@orden/pass/types'
import type { Invite, ItemRow as WireItem, Member, MemberState, VaultRow as WireVault } from '@orden/pass/wire'
import { vaultRowIn } from '@orden/pass/wire'
import { passing } from '../../platform/src/api'
import { attachmentsUnder } from './item-keys'
import type { Person, PersonKey } from './people'
import { checkedKey, PersonChanged, personOf, seenPerson } from './people'
import { heldVault, openedRow, type Held, type HeldVault } from './rows'
import { refusalOf, type Resealed, type Rotation, type ShareApi } from './share-api'
import { mayManage } from './share-rules'
import { STALE } from './sync'
import { vaultBaseOf, type DeviceRows } from './synced'
import { ownersOf } from './vault-trust'

export interface Sharing {
  api: ShareApi
  held: Held
  rows: DeviceRows
  email: string
}
export type InvitedRole = Exclude<Role, 'owner'>
interface KeyAt {
  key: Uint8Array<ArrayBuffer>
  rev: number
  keyVersion: number
  meta: string
}
const TRIES = 3
const UNCHECKED = 'Check their safety code with them first.'
const NOT_EVERYONE = 'a new key covers every member and every item'
class NotTrusted extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'NotTrusted'
  }
}
export function emailOf(email: string): string {
  return email.trim().toLowerCase()
}
function signerOf(held: Held): Signer {
  if (!held.opened.signer) throw new NotTrusted('Pass has no signing key yet. Lock and unlock it.')
  return held.opened.signer
}
function keyOf(member: Member): PersonKey | null {
  return member.pub === null ? null : { pub: member.pub, signPub: member.signPub }
}
export async function personFor(sharing: Sharing, email: string): Promise<Person> {
  const to = emailOf(email)
  return await personOf(sharing.rows, to, await sharing.api.personKey(to))
}
export async function memberPerson(sharing: Sharing, member: Member): Promise<Person> {
  return await personOf(sharing.rows, member.email, keyOf(member))
}
async function ownersHeld(sharing: Sharing, vault: string): Promise<string[]> {
  return await ownersOf(signerOf(sharing.held).pub, vault, heldVault(sharing.held, vault).row)
}
async function vouchOf(
  sharing: Sharing,
  vault: string,
  owners: readonly string[],
  members: readonly Member[],
): Promise<string | null> {
  const me = signerOf(sharing.held).pub
  if (owners.includes(me)) return null
  const vouch = members.find((one) => one.email === sharing.email)?.vouch ?? null
  if (vouch !== null && (await isVouched(vault, me, vouch, owners))) return vouch
  throw new NotTrusted('Only the owner, or a manager the owner made, can do that.')
}
export async function invitedMeta(held: Held, invite: Invite): Promise<VaultMeta | null> {
  if (invite.key === null) return null
  try {
    const key = await unwrapVaultKey(invite.key, held.opened.pair, invite.vault)
    return await openVault(key, invite.vault, invite.meta)
  } catch {
    return null
  }
}
async function vouchGiven(
  sharing: Sharing,
  vault: string,
  role: Role,
  theirs: () => Promise<CheckedSignPub | null> | CheckedSignPub | null | undefined,
): Promise<string | null> {
  const signer = signerOf(sharing.held)
  if (role !== 'manager' || !(await ownersHeld(sharing, vault)).includes(signer.pub)) return null
  const signPub = await theirs()
  return signPub ? await vouchFor(signer, vault, signPub) : null
}
export async function invitedState(
  sharing: Sharing,
  vault: string,
  person: Person,
  role: InvitedRole,
): Promise<MemberState> {
  const box = heldVault(sharing.held, vault)
  const signer = signerOf(sharing.held)
  const owners = await ownersHeld(sharing, vault)
  const mine = await vouchOf(sharing, vault, owners, await sharing.api.members(vault))
  const key = person.key && (await checkedKey(sharing.rows, person.email, person.key))
  return await sharing.api.invite(vault, {
    email: person.email,
    role,
    key: key === null ? null : await wrapVaultKey(box.key, key.pub, vault),
    keyVersion: box.row.keyVersion,
    vouch: await vouchGiven(sharing, vault, role, () => key?.signPub),
    pin: {
      owner: owners.includes(signer.pub) ? signer.pub : await voucherOf(vault, signer.pub, mine, owners),
      vouch: mine,
    },
  })
}
async function voucherOf(vault: string, me: string, vouch: string | null, owners: readonly string[]): Promise<string> {
  for (const owner of owners) {
    if (await isVouched(vault, me, vouch, [owner])) return owner
  }
  throw new NotTrusted('Only the owner, or a manager the owner made, can do that.')
}
export async function confirmedMember(sharing: Sharing, vault: string, person: Person, role: Role): Promise<void> {
  const box = heldVault(sharing.held, vault)
  const member = (await sharing.api.members(vault)).find((one) => one.email === person.email)
  if (!member || member.state === 'active' || member.role !== role) throw new Error('pass: no such invitation')
  const key = person.key && (await checkedKey(sharing.rows, person.email, person.key))
  if (key === null) throw new Error(UNCHECKED)
  if (member.pub !== key.pub) throw new PersonChanged(person.email)
  const vouch = await vouchGiven(sharing, vault, role, () => key.signPub)
  if (vouch !== null) await sharing.api.setRole(vault, person.email, 'manager', vouch)
  const wrapped = await wrapVaultKey(box.key, key.pub, vault)
  await sharing.api.giveKey(vault, person.email, wrapped, box.row.keyVersion)
}
export async function roleGiven(sharing: Sharing, vault: string, email: string, role: InvitedRole): Promise<void> {
  const to = emailOf(email)
  const vouch = await vouchGiven(sharing, vault, role, () => signPubOf(sharing, vault, to))
  await sharing.api.setRole(vault, to, role, vouch)
}
async function signPubOf(sharing: Sharing, vault: string, email: string): Promise<CheckedSignPub | null> {
  const member = (await sharing.api.members(vault)).find((one) => one.email === email)
  const key = member && member.state !== 'confirm' ? keyOf(member) : null
  if (!key?.signPub) return null
  const checked = await checkedKey(sharing.rows, email, key)
  if (checked === null) throw new Error(UNCHECKED)
  return checked.signPub
}
export async function handedOn(sharing: Sharing, vault: string, email: string): Promise<void> {
  const to = emailOf(email)
  const signer = signerOf(sharing.held)
  const signPub = await signPubOf(sharing, vault, to)
  if (!signPub) throw new Error('They need to open Pass once more before they can own it.')
  const handover = await handoverTo(signer, vault, signPub)
  await sharing.api.setOwner(vault, to, handover.sig)
}
export async function acceptedInvite(sharing: Sharing, invite: Invite): Promise<void> {
  const signer = signerOf(sharing.held)
  const from = invite.fromKey
  if (invite.key === null || from === null) {
    throw new NotTrusted('This invitation cannot be checked. Ask them to invite you again.')
  }
  if ((await seenPerson(sharing.rows, emailOf(invite.from), from)) === 'changed') {
    throw new PersonChanged(invite.from)
  }
  const owner = await invitedOwnerOf(invite.vault, from, invite.pin)
  const key = await unwrapVaultKey(invite.key, sharing.held.opened.pair, invite.vault)
  if (owner === null || !(await isProven(invite.vault, invite.keyVersion, key, invite.proof, [owner]))) {
    throw new NotTrusted('This invitation is not signed by the vault’s owner. Pass left it out.')
  }
  await sharing.api.accept(invite.vault, await acceptedOf(signer, invite.vault, owner))
}
async function startOf(sharing: Sharing, vault: string): Promise<KeyAt> {
  const box = heldVault(sharing.held, vault)
  const base = await vaultBaseOf(sharing.rows, vault)
  return {
    key: box.key,
    rev: base?.rev ?? box.row.rev,
    keyVersion: box.row.keyVersion,
    meta: base?.meta ?? box.row.meta,
  }
}
async function startFrom(sharing: Sharing, current: WireVault): Promise<KeyAt> {
  if (current.key === null || current.deleted) throw new Error('pass: no such vault')
  return {
    key: await unwrapVaultKey(current.key, sharing.held.opened.pair, current.id),
    rev: current.rev,
    keyVersion: current.keyVersion,
    meta: current.meta,
  }
}
async function wrappedToEveryone(
  sharing: Sharing,
  vault: string,
  members: readonly Member[],
  owners: readonly string[],
  next: Uint8Array<ArrayBuffer>,
  gone: string,
): Promise<Record<string, string>> {
  const keys: Record<string, string> = {}
  for (const member of members) {
    if (emailOf(member.email) === gone) continue
    if (member.email === sharing.email) {
      keys[member.email] = await wrapVaultKey(next, sharing.held.opened.pair.pub, vault)
      continue
    }
    if (member.state === 'confirm') continue
    const key = keyOf(member)
    if (key === null) {
      if (member.state === 'pending') continue
      throw new Error('pass: a member has no key to share with')
    }
    if ((await seenPerson(sharing.rows, member.email, key)) === 'changed') {
      const owning = member.role === 'owner' || (key.signPub !== null && owners.includes(key.signPub))
      if (owning) throw new PersonChanged(member.email)
      continue
    }
    keys[member.email] = await wrapVaultKey(next, key.pub, vault)
  }
  return keys
}
async function renewedItem(
  row: WireItem,
  from: Uint8Array<ArrayBuffer>,
  to: Uint8Array<ArrayBuffer>,
  keyVersion: number,
): Promise<Resealed> {
  const opened = await openedRow(from, row)
  if (!opened) throw new Error('pass: an item in the vault could not be opened')
  const itemKey = newKey()
  const envelope = await attachmentsUnder(opened.envelope, row.id, opened.itemKey, itemKey)
  const at = { keyVersion, rev: opened.rev ?? row.rev }
  const { key, body } = await sealItem(to, row.vault, row.id, envelope, at, itemKey)
  return { key, body, rev: row.rev }
}
async function rotationOf(sharing: Sharing, vault: string, from: KeyAt, gone: string): Promise<Rotation> {
  const [members, rows] = await Promise.all([sharing.api.members(vault), sharing.api.allVaultItems(vault)])
  const owners = await ownersHeld(sharing, vault)
  const vouch = await vouchOf(sharing, vault, owners, members)
  const next = newKey()
  const keyVersion = from.keyVersion + 1
  const items: Record<string, Resealed> = {}
  for (const row of rows) if (!row.deleted) items[row.id] = await renewedItem(row, from.key, next, keyVersion)
  return {
    rev: from.rev,
    keyVersion,
    meta: await sealVault(next, vault, await openVault(from.key, vault, from.meta)),
    members: await wrappedToEveryone(sharing, vault, members, owners, next, gone),
    items,
    proof: await keyProofOf(signerOf(sharing.held), vault, keyVersion, next, vouch),
  }
}
async function renewedKey(sharing: Sharing, vault: string, gone: string): Promise<void> {
  let from = await startOf(sharing, vault)
  for (let tries = 0; tries < TRIES; tries++) {
    try {
      await sharing.api.rotate(vault, await rotationOf(sharing, vault, from, gone))
      return
    } catch (error) {
      const said = refusalOf(error)
      if (said?.error === NOT_EVERYONE) continue
      if (said?.error !== STALE) throw error
      const current = vaultRowIn(recordIn(said.body)?.current)
      if (current === null) throw error
      if (current.keyVersion > from.keyVersion && !current.renew) return
      from = await startFrom(sharing, current)
    }
  }
  throw new Error('pass: the vault kept changing while its key was renewed')
}
export async function removedMember(sharing: Sharing, vault: string, email: string): Promise<void> {
  const gone = emailOf(email)
  const owners = await ownersHeld(sharing, vault)
  await vouchOf(sharing, vault, owners, await sharing.api.members(vault))
  try {
    await sharing.api.removeMember(vault, gone)
  } catch (error) {
    if (refusalOf(error)?.error !== 'no such member') throw error
  }
  await renewedKey(sharing, vault, gone)
}
async function ownerOfMembers(sharing: Sharing, vault: string): Promise<string | null> {
  const owner = (await sharing.api.members(vault)).find((one) => one.role === 'owner')
  const key = owner ? keyOf(owner) : null
  if (!owner || !key?.signPub) return null
  return (await seenPerson(sharing.rows, owner.email, key)) === 'changed' ? null : key.signPub
}
async function backfilledVault(sharing: Sharing, vault: string, box: HeldVault): Promise<boolean> {
  const signer = signerOf(sharing.held)
  const { row } = box
  const pinned = await pinnedOwnerOf(signer.pub, vault, row.accepted ?? null)
  const owning = row.role === 'owner'
  const proven = !owning || (await isProven(vault, row.keyVersion, box.key, row.proof ?? null, [signer.pub]))
  if (pinned !== null && proven) return false
  const owner = owning ? signer.pub : (pinned ?? (await ownerOfMembers(sharing, vault)))
  if (owner === null) return false
  await sharing.api.trust(vault, {
    ...(pinned === null ? { accepted: await acceptedOf(signer, vault, owner) } : {}),
    ...(proven
      ? {}
      : {
          proof: await keyProofOf(signer, vault, row.keyVersion, box.key, null),
          keyVersion: row.keyVersion,
        }),
  })
  return true
}
export interface Backfilled {
  changed: boolean
  whole: boolean
}
export async function trustBackfilled(sharing: Sharing): Promise<Backfilled> {
  const done = { changed: false, whole: true }
  for (const [vault, box] of sharing.held.vaults) {
    if (box.row.pending) continue
    try {
      if (await backfilledVault(sharing, vault, box)) done.changed = true
    } catch {
      done.whole = false
    }
  }
  return done
}
const stuck = new WeakMap<HeldVault, string>()
function willPass(error: unknown): boolean {
  const said = refusalOf(error)
  return said ? passing(said.status) : error instanceof TypeError
}
export async function keysRenewed(sharing: Sharing): Promise<boolean> {
  let renewed = false
  for (const [vault, box] of sharing.held.vaults) {
    if (!box.row.renew || !mayManage(box.vault)) continue
    const items = (await sharing.rows.items()).filter((one) => one.vault === vault)
    const inside = items.map((one) => `${one.id} ${String(one.rev)}`).join()
    if (stuck.get(box) === inside) continue
    try {
      await renewedKey(sharing, vault, '')
      renewed = true
    } catch (error) {
      if (!willPass(error)) stuck.set(box, inside)
    }
  }
  return renewed
}
