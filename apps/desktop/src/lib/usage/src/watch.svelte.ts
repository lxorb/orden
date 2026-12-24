import type { Entry } from '@orden/contracts'
import { dayOf, sizeOf, startupOfMs, usageEventOf, type UsageEvent } from '@orden/sync-core'
import { account, request } from '../../accounts/src/api'
import {
  every,
  systemFacts,
  systemLocale,
  log,
  oneAtATime,
  isDesktop,
  isMobile,
  isNative,
  invoke,
} from '../../platform/src/api'
import { workspace } from '../../workspace/src/api'
import { type Tally, usageChoice } from './choice.svelte'
import { flush, queued, release, sendable } from './queue'
import { commonOf } from './system'
import { started, spent } from './tally'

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
  const { days, pinged } = usageChoice.now
  const past = Object.entries(days).filter(([day]) => day < today)
  const pings: UsageEvent[] = pinged === today ? [] : [{ ...common(), kind: 'daily', day: today }]
  if (!past.length && !pings.length) return
  const events = [...pings, ...past.map(([day, tally]) => dayEvent(day, tally))].flatMap(checked)
  usageChoice.change((was) => ({
    days: Object.fromEntries(Object.entries(was.days).filter(([day]) => day >= today)),
    queue: queued(was.queue, events),
    pinged: today,
  }))
}
const sendQueued = oneAtATime(() => flush((events) => request('/v1/usage', { body: { events } })))
const inFront = (): Promise<boolean> =>
  isDesktop ? invoke<boolean>('window_in_front').catch(() => false) : Promise.resolve(document.hasFocus())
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
  try {
    return await invoke<boolean>('usage_held')
  } catch {
    return true
  }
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
