import type { Opened } from '@orden/pass/keys'
import type { Run, Written } from './run'
import { tokensOf } from './run'
import type { Window } from './world'

interface Shown {
  at: Window
  places: { vault: string; id: string; shared: boolean; tokens: string[]; whole: string }[]
  history: Set<string>
  vaults: string
  keys: Map<string, Uint8Array<ArrayBuffer>>
  opened: Opened
  keyring: string
}
async function shownOn(at: Window): Promise<Shown> {
  const { rows, local, deviceRows } = at.graph
  const held = await at.held()
  if (!held) throw new Error(`${at.device.name} is ${at.pass.state}`)
  const history = new Set<string>()
  for (const id of new Set((await local.readItems()).map((one) => one.id))) {
    for (const one of await rows.openedVersions(deviceRows, held, id)) {
      for (const token of tokensOf(one.envelope)) history.add(token)
    }
  }
  const places = [...held.places.values()].map(({ item }) => ({
    vault: item.vault,
    id: item.id,
    shared: (held.vaults.get(item.vault)?.row.members ?? 1) > 1,
    tokens: tokensOf(item),
    whole: JSON.stringify([item.vault, item.id, item.content, item.trashed, item.attachments.map((one) => one.id)]),
  }))
  places.sort((a, b) => (a.whole < b.whole ? -1 : 1))
  const vaults = [...held.vaults.values()]
    .map(({ row, vault }) => [row.id, vault.name, row.role, row.members, row.keyVersion].join())
    .sort()
    .join('\n')
  return {
    at,
    places,
    history,
    vaults,
    keys: new Map([...held.vaults].map(([id, box]) => [id, box.key])),
    opened: held.opened,
    keyring: JSON.stringify((await local.readKeyring())?.keyring),
  }
}
const brief = (all: readonly string[]) =>
  all
    .map((one) => `${one.slice(41, 45)} ${(/"title":"\w*"|"password":"\w*"|"note":"\w*"/g.exec(one) ?? []).join()}`)
    .join('; ')
export async function placesOn(run: Run): Promise<string[]> {
  const all: string[] = []
  for (const { name, windows } of run.world.devices) {
    const [at] = windows
    const shown = at && (await at.run(() => shownOn(at)).catch(() => null))
    for (const one of shown?.places ?? [])
      all.push(`${name} ${one.vault.slice(0, 4)}/${one.id.slice(0, 4)} ${one.tokens.join(' ')}`)
  }
  return all
}
export async function judged(run: Run): Promise<string[]> {
  const { world, written, ended } = run
  const faults = [...run.faults]
  const shown: Shown[] = []
  for (const device of world.devices) {
    const [at] = device.windows
    if (at) shown.push(await at.run(() => shownOn(at)))
  }
  for (const one of world.distrusted) faults.push(`${one.by} distrusted ${one.reason} ${one.vault} ${one.item ?? ''}`)
  const landed = new Map<string, { n: number; vault: string; id: string; by: string }[]>()
  for (const one of world.landings) {
    const kept = world.keys.get(`${one.vault}:${String(one.keyVersion)}`)
    const theirs = shown.find((it) => it.at.device.person === kept?.person)
    if (!kept || !theirs) {
      faults.push(`landing ${String(one.n)} has no key`)
      continue
    }
    if (one.role === null || one.role === 'viewer') faults.push(`${one.by} wrote as ${one.role ?? 'nobody'}`)
    const { keys } = theirs.at.graph
    const key = await keys.unwrapVaultKey(kept.key, theirs.opened.pair, one.vault)
    const { envelope } = await keys.openItem(key, one.vault, one.id, one.key, one.body, one.keyVersion)
    for (const token of tokensOf(envelope)) {
      landed.set(token, [...(landed.get(token) ?? []), one])
    }
  }
  const liveIn = (token: string) => shown.filter((one) => one.places.some((place) => place.tokens.includes(token)))
  const isEnded = (one: Written): boolean => {
    const { token, device, n } = one
    const lands = landed.get(token) ?? []
    if (lands.some((it) => world.closed.some((one) => one.vault === it.vault && it.n < one.n && one.seen[it.id])))
      return true
    return ended.some((end) => {
      if (end.tokens.has(token)) return true
      const inside = lands.some((it) => end.items.has(it.id) && it.n <= Math.max(end.knew, 0))
      const isTheirs = end.device === device && n <= end.n
      return inside || (isTheirs && (end.items.has(one.item ?? '') || lands.some((it) => end.items.has(it.id))))
    })
  }
  const isLeft = (one: Written): boolean => {
    const later = world.landings.filter((it) => it.id === one.item && it.n > one.knew)
    const isReplaced =
      later.some((it) => it.device !== one.device.name) || [...written.values()].some((it) => it.over === one.token)
    const isOut = (vault: string) =>
      world.closed.some((it) => it.vault === vault) ||
      world.outs.some((it) => it.vault === vault && it.email === one.device.person.email && it.n > one.knew)
    return isReplaced && [one.vault, ...later.map((it) => it.vault)].some((vault) => vault && isOut(vault))
  }
  const isGone = (one: Written): boolean =>
    isEnded(one) || isLeft(one) || [...written.values()].some((it) => it.over === one.token && isGone(it))
  for (const one of written.values()) {
    const { token, device, kept, n } = one
    if (!kept || liveIn(token).length || shown.some((it) => it.history.has(token)) || isGone(one)) continue
    const where = (landed.get(token) ?? [])
      .map((it) => `${String(it.n)}:${it.vault.slice(0, 4)}/${it.id.slice(0, 4)}`)
      .join(' ')
    faults.push(`lost ${token} of ${device.name}, written at ${String(n)}, landed ${where || 'nowhere'}`)
  }
  for (const { token, device, kept, item } of written.values()) {
    const here = shown.find((one) => one.at.device === device)
    if (!kept || !landed.has(token) || !here?.places.some((one) => one.id === item)) continue
    const isOut = ({ vault }: { vault: string }) =>
      world.closed.some((one) => one.vault === vault) ||
      world.outs.some((one) => one.vault === vault && one.email === device.person.email)
    if (landed.get(token)?.some((one) => one.id !== item && isOut(one))) continue
    if (here.history.has(token) || here.places.some((one) => one.tokens.includes(token))) continue
    if (!ended.some((end) => end.tokens.has(token))) faults.push(`forgot ${token} of ${device.name}`)
  }
  for (const end of ended.filter((one) => one.sure && ['remove', 'emptyTrash'].includes(one.why))) {
    const isOthers = (id: string) =>
      world.landings.some(
        (it) => it.id === id && (it.members.length > 1 || (it.device !== end.device.name && it.n > end.knew)),
      )
    const back = (one: Shown) => one.places.find((it) => !it.shared && end.items.has(it.id) && !isOthers(it.id))
    for (const one of shown.filter((it) => it.at.device.person === end.device.person)) {
      const place = back(one)
      if (place) faults.push(`${one.at.device.name} has ${place.id.slice(0, 4)} back, which ${end.device.name} deleted`)
    }
  }
  for (const one of shown) {
    const own = one.places.filter((place) => !place.shared)
    const ids = own.map((place) => place.id)
    const twice = ids.filter((id, at) => ids.indexOf(id) !== at)
    const { email } = one.at.device.person
    const wroteIn = (vaults: readonly string[]) =>
      world.devices.filter(
        ({ person }) =>
          person.email === email || world.outs.some((it) => it.email === person.email && vaults.includes(it.vault)),
      ).length
    if (twice.length) faults.push(`${one.at.device.name} has ${twice[0]?.slice(0, 4) ?? ''} in two vaults`)
    for (const token of written.keys()) {
      const all = own.filter((place) => place.tokens.includes(token))
      if (all.length > wroteIn(all.map((place) => place.vault)) + 1)
        faults.push(`twice ${token} on ${one.at.device.name}: ${all.map((it) => it.id.slice(0, 4)).join()}`)
    }
    for (const two of shown) {
      if (two === one) break
      const same = two.at.device.person === one.at.device.person
      const pair = `${two.at.device.name} and ${one.at.device.name}`
      if (same && two.keyring !== one.keyring) faults.push(`${pair} differ in the keyring`)
      if (same && two.vaults !== one.vaults) faults.push(`${pair} differ in vaults:\n${two.vaults}\n--\n${one.vaults}`)
      for (const vault of two.keys.keys()) {
        if (!one.keys.has(vault)) continue
        const inside = (it: Shown) => it.places.filter((place) => place.vault === vault).map((place) => place.whole)
        if (inside(one).join('\n') !== inside(two).join('\n')) {
          faults.push(`${pair} differ in ${vault.slice(0, 4)}:\n${brief(inside(two))} -- ${brief(inside(one))}`)
        }
      }
    }
    for (const item of one.at.pass.items) {
      for (const file of item.attachments) {
        const bytes = await one.at
          .run(() => one.at.pass.fileBytes(item.id, file.id))
          .catch((error: unknown) => String(error))
        const said = typeof bytes === 'string' ? bytes : new TextDecoder().decode(bytes)
        const by = written.get(file.name)
        if (by && world.roleOf(item.vault, by.device.person.email) === null) continue
        if (by && ended.some((end) => end.device === by.device && end.items.has(item.id))) continue
        if (said !== `bytes of ${file.name}`)
          faults.push(`${one.at.device.name} cannot open ${file.name} of ${item.id.slice(0, 4)}: ${said}`)
      }
    }
    for (const row of world.env.db
      .prepare('select id, key_version from pass_vaults where deleted_at is null')
      .all() as {
      id: string
      key_version: number
    }[]) {
      const member = world.roleOf(row.id, email) !== null
      if (member !== one.keys.has(row.id))
        faults.push(`${one.at.device.name} ${member ? 'lacks' : 'still holds'} ${row.id.slice(0, 4)}`)
      const known = one.at.device.held
      const isAsked = world.env.db
        .prepare('select 1 from pass_members where vault_id = ? and email = ? and key is not null')
        .get(row.id, email)
      if (!member && !isAsked && (known.get(row.id) ?? 0) >= row.key_version) {
        faults.push(`${email} still knows the key of ${row.id.slice(0, 4)}`)
      }
    }
  }
  return faults
}
