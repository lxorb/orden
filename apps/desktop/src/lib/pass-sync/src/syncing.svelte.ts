import type { Invite } from '@orden/pass/wire'
import { untrack } from 'svelte'
import { account, BASE, request, type SignIn } from '../../accounts/src/api'
import { unawaited } from '@orden/contracts'
import { everyInFront, sentQuiet, roomDelay, log } from '../../platform/src/api'
import { passOn } from '../../gates/src/api'
import { hub } from '../../sync-client/src/api'
import { deviceRows } from './device-rows'
import { type Outcome, syncOnce } from './exchange'
import { pass } from './store.svelte'
import { PassApi, type PassCall } from './sync'
import type { SyncWorld } from './sync-world'
import { invitesOf } from './synced'

export type PassSyncState = 'off' | 'syncing' | 'offline' | Outcome
const SETTLE = 800
const EVERY = 5 * 60_000
function callWith(token: SignIn): PassCall {
  return (path, method, body) =>
    request(path, { ...(method ? { method } : {}), ...(body === undefined ? {} : { body }), token })
}
class PassSync {
  state = $state<PassSyncState>('off')
  at = $state<number | null>(null)
  invites = $state.raw<Invite[]>([])
  private running: Promise<void> | null = null
  private next: Promise<void> | null = null
  private backfilled = false
  refresh(): Promise<void> {
    if (this.running) {
      this.next ??= this.running
        .catch(() => undefined)
        .then(() => {
          this.next = null
          return this.refresh()
        })
      return this.next
    }
    this.running = this.run().finally(() => {
      this.running = null
    })
    return this.running
  }
  signedOut(): void {
    pass.lock()
    this.backfilled = false
    this.state = 'off'
    this.at = null
    this.invites = []
    pass.conflict = false
  }
  private worldFor(id: string, email: string, me: SignIn): SyncWorld {
    return {
      api: new PassApi(callWith(me), () => hub.device),
      rows: deviceRows,
      account: id,
      email,
      exclusive: (run) => pass.exclusive(run),
      invited: (invites) => {
        if (me.stands()) this.invites = invites
      },
      distrusted: (problem) => {
        pass.distrusted(problem)
      },
      files: async () => (await import('./file-sync')).worldFiles(BASE, me),
      defaultVault: () => pass.settings.defaultVault,
    }
  }
  private async run(): Promise<void> {
    const { me, user } = account
    if (!me || !user) {
      this.state = 'off'
      return
    }
    if (pass.state === 'loading') await pass.start()
    if (!me.stands()) return
    this.state = 'syncing'
    try {
      const outcome = await syncOnce(this.worldFor(user.id, user.email, me))
      if (!me.stands()) return
      pass.accountHeard(user.id)
      this.state = outcome
      pass.conflict = outcome === 'conflict'
      if (outcome === 'synced') this.at = Date.now()
      if (outcome !== 'synced' || pass.state !== 'open') return
      if (!this.backfilled) {
        const { changed, whole } = await pass.backfillTrust()
        if (!me.stands()) return
        this.backfilled = whole
        if (changed) unawaited(this.refresh())
      }
      if (await pass.renewKeys()) unawaited(this.refresh())
    } catch (error) {
      if (!me.stands()) return
      log('warn', `pass: sync stopped: ${error instanceof Error ? error.message : String(error)}`)
      this.state = 'offline'
    }
  }
}
export const passSync = new PassSync()
account.forgetWithSession(() => passSync.signedOut())
let started = false
export function startPassSync(): void {
  if (started) return
  started = true
  let retry: ReturnType<typeof setTimeout> | undefined
  let tries = 0
  const synced = async () => {
    clearTimeout(retry)
    if (!passOn()) return
    await passSync.refresh()
    clearTimeout(retry)
    if (passSync.state !== 'offline') {
      tries = 0
      return
    }
    tries++
    retry = setTimeout(now, roomDelay(tries))
  }
  const now = () => void synced()
  pass.synced = synced
  pass.onLocalChange(sentQuiet(now, SETTLE))
  hub.on('pass', now)
  hub.opened(now)
  everyInFront(now, EVERY)
  if (typeof window !== 'undefined') {
    window.addEventListener('focus', now)
    window.addEventListener('online', now)
  }
  void invitesOf(deviceRows)
    .then((invites) => {
      passSync.invites = invites
    })
    .catch(() => undefined)
  $effect.root(() => {
    $effect(() => {
      const who = account.user?.id ?? null
      untrack(() => {
        if (who) now()
        else passSync.signedOut()
      })
    })
    $effect(() => {
      if (pass.state !== 'open') return
      untrack(now)
    })
  })
}
