import { portOf, sayNotice, type SyncPairing } from '@orden/contracts'
import { account, api, ApiError, type By } from '../../accounts/src/api'
import {
  askedOf,
  forgetHome,
  homeOf,
  keepAsked,
  keepHomes,
  leaveSpaces,
  leftByAnother,
  meetsByName,
} from '../../left-spaces/src/api'
import { forgetSeedSpace, seedSpaceRoot } from '../../seeded/src/api'
import { seedsGone, untouchedSeedSpace } from './seed-space'
import { planSpaces } from './space-plan'
import { mendSharedCopies } from './shared-copies'
import { log, nameOf, samePath, invoke, readText, quietly } from '../../platform/src/api'
import { returning } from '../../sync-left/src/api'
import { workspace } from '../../workspace/src/api'
import { holder, owed, send, settle } from '../../space-owed/src/api'

const inTheAir = new WeakMap<SyncPairing, Promise<void>>()
let last: Promise<unknown> = Promise.resolve()
export function pairSpaces(token: By, pairing: SyncPairing): Promise<void> {
  const running = inTheAir.get(pairing)
  if (running) return running
  const made: string[] = []
  const now = last
    .catch(quietly)
    .then(() => pairOnce(token, pairing, made))
    .then(() => (made.length ? account.loadSpaces().catch(quietly) : undefined))
    .finally(rolesPaired)
    .finally(() => inTheAir.delete(pairing))
  last = now
  inTheAir.set(pairing, now)
  return now
}
async function rolesPaired(): Promise<void> {
  ;(await import('../../sharing/src/api')).rememberRoles()
}
async function untouchedDefault(): Promise<string | null> {
  if (!account.user) return null
  return await untouchedSeedSpace(
    seedSpaceRoot(),
    workspace.spaces.map((space) => space.root),
    {
      tree: (root) => invoke('read_tree', { root }),
      note: (path) => readText(path),
    },
  )
}
async function endsSettled(token: By, who: string): Promise<Set<string>> {
  await settle(token, who, 'name')
  return await settle(token, who, 'end')
}
async function removed(root: string): Promise<boolean> {
  const held = () => workspace.spaces.find((one) => samePath(one.root, root))
  const space = held()
  if (space) await workspace.deleteSpace(space.id, true)
  return !held()
}
async function handedOver(root: string, spaceId: string): Promise<string> {
  await seedsGone(root, workspace)
  const space = workspace.spaces.find((one) => samePath(one.root, root))
  const name = account.space(spaceId)?.name
  if (!space || name === undefined || workspace.spaces.some((one) => one.name === name)) return root
  await workspace.renameSpace(space.id, name)
  return workspace.spaces.find((one) => one.id === space.id)?.root ?? root
}
async function renamedApart(space: { readonly id: string; readonly name: string }): Promise<void> {
  const { apartName } = await returning()
  const taken = new Set([...workspace.spaces, ...account.spaces].map((one) => one.name))
  await workspace.renameSpace(space.id, apartName(space.name, taken), (error) => {
    throw error
  })
}
export async function placedApart(root: string, spaceId: string): Promise<string | null> {
  const remote = account.space(spaceId)
  const stranger = workspace.spaces.find((one) => samePath(one.root, root))
  if (!remote || !stranger) return null
  forgetHome(root)
  if (stranger.name === remote.name) await renamedApart(stranger)
  const who = account.user?.id ?? null
  const housed = workspace.spaces.some((one) => one.name === remote.name && homeOf(one.root, who) !== null)
  return workspace.adoptSpace(remote.name, housed || remote.role !== 'owner', spaceId)
}
async function pairOnce(token: By, pairing: SyncPairing, made: string[]): Promise<void> {
  const { me } = account
  const who = account.user?.id ?? null
  await workspace.spacesKnown()
  const seeded = seedSpaceRoot()
  const theirs = (root: string) => leftByAnother(root, who)
  const mirrors = pairing.pairs()
  const owes = holder()
  const ending = owes === null ? new Set<string>() : await endsSettled(token, owes)
  const kept = new Set(mirrors.map((one) => one.spaceId))
  for (const { id, root, removed } of workspace.heldSpaces) {
    if (!removed || !account.deletedSpaces.includes(removed)) continue
    forgetHome(root)
    workspace.changeSpaces((all) => all.filter((one) => one.id !== id))
  }
  for (const space of workspace.spaces) {
    if (theirs(space.root) || meetsByName(space.root, who)) continue
    const asked = askedOf(space.root, who)
    const named = account.spaces.some((one) => one.name === space.name && one.id !== asked)
    if (named) await renamedApart(space).catch(quietly)
  }
  const local = workspace.spaces
    .filter((space) => !theirs(space.root))
    .map((space) => ({ name: space.name, root: space.root }))
  const untouched = await untouchedDefault()
  const plan = planSpaces({
    local,
    remote: account.spaces
      .filter((space) => !ending.has(space.id) || kept.has(space.id))
      .map((space) => ({
        id: space.id,
        name: space.name,
        shared: space.role !== 'owner',
      })),
    mirrors,
    homes: local.flatMap(({ root }) => {
      const spaceId = homeOf(root, who)
      return spaceId === null ? [] : [{ root, spaceId }]
    }),
    asked: local.flatMap(({ root }) => {
      const spaceId = askedOf(root, who)
      return spaceId === undefined ? [] : [{ root, spaceId }]
    }),
    apart: local.flatMap(({ root }) => (meetsByName(root, who) ? [] : [root])),
    deleted: account.deletedSpaces,
    removed: workspace.heldSpaces.flatMap((one) => one.removed ?? []),
    untouched,
  })
  for (const root of plan.remove) {
    const locked = mirrors.some((one) => samePath(one.root, root) && account.lockedSpaces.includes(one.spaceId))
    if (locked && (await pairing.unsent?.(root))) continue
    if (!(await removed(root))) continue
    if (mirrors.some((one) => one.shared && samePath(one.root, root))) {
      sayNotice(`You are no longer in ${nameOf(root)}. Its notes on this device went to Recently deleted.`)
    }
    pairing.unpair(root)
    forgetHome(root)
  }
  for (const root of plan.detach) pairing.unpair(root)
  for (const root of plan.drop) if (!(await pairing.unsent?.(root))) pairing.unpair(root)
  const shared = (id: string) => account.space(id)?.role !== 'owner'
  for (const { root, spaceId } of plan.pair) {
    const given = untouched !== null && samePath(root, untouched)
    pairing.pair(given ? await handedOver(root, spaceId) : root, spaceId, shared(spaceId))
    if (given) forgetSeedSpace()
  }
  if (who && account.user) {
    const archived = portOf('spaces.archived')
    for (const { name, root } of plan.upload) {
      const asked = askedOf(root, who) ?? crypto.randomUUID()
      keepAsked(who, root, asked)
      const { space: remote } = await api.createSpace(token, name, asked).catch((error: unknown) => {
        if (error instanceof ApiError && error.status === 400) keepAsked(who, root, undefined)
        throw error
      })
      pairing.pair(root, remote.id, false)
      made.push(remote.id)
      if (archived.ok) await archived.value.made({ id: remote.id, root })
      leaveSpaces(who, [root])
      keepHomes(who, [{ root, spaceId: remote.id }])
      if (remote.name !== name) await send(token, who, 'name', remote.id, name)
    }
  }
  if (seeded !== null && pairing.pairs().some((one) => samePath(one.root, seeded))) forgetSeedSpace()
  const paired = () => pairing.pairs()
  for (const space of plan.adopt) {
    if (!account.space(space.id)) continue
    if (owes !== null && owed(owes, 'end')[space.id]) continue
    if (paired().some((one) => one.spaceId === space.id)) continue
    const taken =
      shared(space.id) ||
      workspace.spaces.some(
        (one) =>
          one.name === space.name &&
          (!meetsByName(one.root, who) || paired().some((pair) => samePath(pair.root, one.root))),
      )
    const root = await workspace.adoptSpace(space.name, taken, space.id).catch((error: unknown) => {
      log('warn', `pairing: ${space.id} was not made here: ${String(error)}`)
      return null
    })
    if (root) pairing.pair(root, space.id, shared(space.id))
    if (root && who) leaveSpaces(who, [root])
  }
  if (who) {
    leaveSpaces(
      who,
      paired()
        .map((one) => one.root)
        .filter((root) => !theirs(root)),
    )
    keepHomes(
      who,
      paired().filter((one) => !theirs(one.root)),
    )
  }
  const holding = holder()
  for (const remote of account.spaces) {
    const pair = paired().find((one) => one.spaceId === remote.id)
    if (!pair) continue
    const root = workspace.spaces.find((one) => samePath(one.root, pair.root))?.root ?? pair.root
    const chosen = owes !== null && (await settle(token, owes, 'icon', remote.id)).size
    const unsaid = chosen ? null : workspace.device.applyIcon(root, remote.icon ?? null, remote.tint)
    if (unsaid && remote.role === 'owner') {
      await api.setSpaceIcon(token, remote.id, remote.icon ?? null, unsaid).catch(quietly)
      await account.loadSpaces().catch(quietly)
    }
    pairing.share(pair.root, remote.role !== 'owner')
    if (holding === null) continue
    await workspace.bookmarks.adopt(root, remote, holding)
  }
  if (me && who) {
    const pairs = paired()
    await import('../../protect/src/api').then((one) => one.pulled(me, who, pairs)).catch(quietly)
  }
  if (who) await mendSharedCopies(token, who, pairing, mirrors).catch(quietly)
  if (owes !== null && (await settle(token, owes, 'order')).size) return
  const order = paired()
  await workspace.applySpaceOrder(
    account.spaces.flatMap((space) => {
      const pair = order.find((one) => one.spaceId === space.id)
      return pair ? [pair.root] : []
    }),
  )
}
