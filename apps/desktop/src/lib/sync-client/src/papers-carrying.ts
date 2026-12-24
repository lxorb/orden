import { type SyncSignIn, unawaited } from '@orden/contracts'
import { account, api } from '../../accounts/src/api'
import {
  fileBytes,
  readDisk,
  sha256,
  rootedAt,
  Kept,
  recordOf,
  isString,
  invokeArriving,
  isNative,
  joinPath,
  readText,
  writeBytesOver,
} from '../../platform/src/api'
import { isPagesTarget } from '@orden/markdown/links'
import type { Mirror } from '../../sync-mirror/src/api'
import { type Carried, type Carrying, carryPapers, forgetLacking, paperFor } from './papers-carried'
import { workspace } from './ports'
import { syncTrouble } from './trouble.svelte'

const EVERY = 3000
let carrying: Promise<void> | null = null
let listing: ReturnType<typeof setTimeout> | undefined
let lastAt = 0
let last: SyncSignIn | null = null
const records: Record<string, Kept<Record<string, string>>> = {}
function carriedFor(whose: string): Carrying['carried'] {
  const record = (records[whose] ??= new Kept(`orden:papers-carried:${whose}`, (saved) => recordOf(saved, isString)))
  return {
    has: (id) => id in record.now,
    set: (id, hash) => record.change((held) => ({ ...held, [id]: hash })),
  }
}
export async function paperTaken(id: string, bytes: Uint8Array): Promise<boolean> {
  const hash = await sha256(bytes)
  return Object.values(records).some((record) => record.now[id] === hash)
}
function how(by: SyncSignIn, whose: string): Carrying {
  return {
    exists: onDisk,
    async stamp(path) {
      const read = await readDisk('file_stamp', { path })
      return read.kind === 'there' ? JSON.stringify(read.value) : null
    },
    async read(path) {
      return await fileBytes(path).catch(() => null)
    },
    async write(path, bytes) {
      await writeBytesOver(invokeArriving, path, bytes, 'none', { arrived: true })
      clearTimeout(listing)
      listing = setTimeout(() => unawaited(workspace().loadTree()), 200)
    },
    text: readText,
    hash: (bytes) => sha256(bytes),
    async up(hash, bytes) {
      await api.putBlob(by, hash, 'application/pdf', bytes.slice().buffer)
    },
    async hold(id, hash) {
      await api.holdPaper(by, id, hash)
    },
    down: (id) => api.notePaper(by, id),
    carried: carriedFor(whose),
    said: (words) => syncTrouble.say(words),
  }
}
async function onDisk(path: string): Promise<boolean> {
  if (isNative) return (await readDisk('file_stamp', { path })).kind !== 'gone'
  return await invokeArriving<unknown>('read_asset', { path }).then(
    (held) => typeof held === 'string',
    () => false,
  )
}
export function mirroredPages(
  mirrors: readonly Mirror[],
  spaces: readonly { root: string; name: string }[],
  reads: (spaceId: string) => boolean,
): Carried[] {
  const out: Carried[] = []
  for (const mirror of mirrors) {
    const space = rootedAt(spaces, mirror.root)
    if (!space) continue
    const writes = !reads(mirror.spaceId)
    for (const [path, held] of Object.entries(mirror.notes)) {
      if (isPagesTarget(path)) {
        out.push({ path: joinPath(mirror.root, path), id: held.id, writes, space: space.name })
      }
    }
  }
  return out
}
export function carryNow(notes: () => Carried[]): Promise<void> {
  const { signIn } = account
  const whose = account.user?.id
  if (!signIn || !whose || carrying || Date.now() - lastAt < EVERY) return Promise.resolve()
  lastAt = Date.now()
  if (!last?.stands()) forgetLacking()
  last = signIn
  carrying = carryPapers(notes(), how(signIn, whose)).finally(() => (carrying = null))
  return carrying
}
export async function paperFromAccount(id: string, note: string | null): Promise<Uint8Array | null> {
  const { signIn } = account
  if (!signIn) return null
  return await paperFor(id, note, how(signIn, account.user?.id ?? 'guest'))
}
