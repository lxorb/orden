import type { Entry } from '@orden/contracts'
import { dayOf, sizeOf, startupOfMs, usageEventOf, type UsageEvent } from '@orden/sync-core'
import { account, request } from '../../accounts/src/api'
import {
  every,
  systemFacts,
  systemLocale,
  log,
  amend,
  oneAtATime,
  stored,
  isDesktop,
  isMobile,
  isNative,
  invoke,
  quietly,
  thisApp,
} from '../../platform/src/api'
import { workspace } from '../../workspace/src/api'
import { type Tally, usageChoice } from './choice.svelte'
import { enqueue, flush, release, sendable } from './queue'
import { commonOf } from './system'
import { started, spent, takeTallies } from './tally'

const USAGE_PINGED = 'orden:usage-pinged'
const A_MINUTE = 60 * 1000
const AN_HOUR = 60 * A_MINUTE
const FIRST_SEND = 30 * 1000
function metered(): boolean {
  const connection = (navigator as { connection?: { saveData?: boolean; type?: string } }).connection
  return !navigator.onLine || connection?.saveData === true || connection?.type === 'cellular'
}
function common() {
  return {
    v: 1 as const,
    ...commonOf({
      version: __APP_VERSION__,
      channel: release() ?? 'unstable',
      native: isNative ? systemFacts() : null,
      mobile: isMobile,
      agent: navigator.userAgent,
      language: systemLocale(),
      width: window.screen.width,
      signedIn: account.signedIn,
    }),
    install: usageChoice.install(),
  }
}
function notesIn(entry: Entry | null): number {
  if (!entry) return 0
  if (!entry.is_dir) return 1
  return entry.children.reduce((sum, one) => sum + notesIn(one), 0)
}
function dayEvent(day: string, tally: Tally): UsageEvent {
  return {
    ...common(),
    kind: 'usage',
    day,
    ...tally,
    sizes: {
      notes: sizeOf(notesIn(workspace.tree)),
      spaces: sizeOf(workspace.spaces.length),
      tabs: sizeOf(workspace.tabs.length),
    },
  }
}
function checked(event: UsageEvent): UsageEvent[] {
  const said = usageEventOf(event)
  if (typeof said !== 'string') return [said]
  log('warn', `usage: ${said}`)
  return []
}
function roll(): void {
  if (!usageChoice.helping) return
  const today = dayOf(Date.now())
  const days = Object.entries(takeTallies(today)).map(([day, tally]) => dayEvent(day, tally))
  const pings: UsageEvent[] = stored(USAGE_PINGED) === today ? [] : [{ ...common(), kind: 'daily', day: today }]
  if (days.length || pings.length) enqueue([...pings, ...days].flatMap(checked))
  if (pings.length) amend(USAGE_PINGED, () => today)
}
const sendQueued = oneAtATime(() => flush((events) => request('/v1/usage', { body: { events } })))
const inFront = (): Promise<boolean> => (isDesktop ? invoke('window_in_front') : Promise.resolve(document.hasFocus()))
async function tick(): Promise<void> {
  if (document.visibilityState === 'visible' && (await inFront())) {
    const kind = workspace.active?.kind
    if (kind) spent('tabs', kind)
    if (workspace.panel) spent('features', `panel-${workspace.panel}`)
  }
  roll()
}
function idle(work: () => void): void {
  if (typeof requestIdleCallback === 'function') requestIdleCallback(work, { timeout: A_MINUTE })
  else setTimeout(work, 0)
}
async function held(): Promise<boolean> {
  if (!isNative || isMobile) return false
  return thisApp()
    .then((app) => app.usageHeld)
    .catch((error: unknown) => {
      quietly(error)
      return true
    })
}
export async function watchUsage(sending: boolean): Promise<() => void> {
  if (!sending || !sendable({ release: release(), held: await held() })) return () => undefined
  started(startupOfMs(performance.now()))
  roll()
  const send = () =>
    idle(() => {
      roll()
      if (!metered()) void sendQueued()
    })
  const stopTicking = every(() => idle(() => void tick()), A_MINUTE)
  const first = setTimeout(send, FIRST_SEND)
  const stopSending = every(send, AN_HOUR)
  window.addEventListener('online', send)
  return () => {
    stopTicking()
    stopSending()
    clearTimeout(first)
    window.removeEventListener('online', send)
  }
}
