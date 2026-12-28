import './lib/backend-ports'
import {
  after,
  invoke,
  isDesktop,
  isMobile,
  platform,
  mark,
  markPainted,
  watchFirstInput,
} from './lib/platform/src/api'
import './lib/launch/src/renamed.svelte'
import './lib/sync-ports'
import './lib/theme-ports'
import './lib/sharing-ports'
import './lib/terminal-ports'
import './lib/plane-ports'
import './lib/chat-ports'
import './lib/workspace-ports'
import './lib/reader-ports'
import './lib/features'
import '@orden/themes'
import { mount, unmount } from 'svelte'
import App from './App.svelte'
import { loadCopyingIn } from './lib/frame/src/api'
import { watchPresses } from './lib/downloads/src/api'

mark('modules evaluated')
Object.assign(window, { ordenBuild: __ORDEN_BUILD__ })
if (isMobile) {
  const meta = document.querySelector('meta[name="viewport"]')
  meta?.setAttribute('content', `${meta.getAttribute('content')}, maximum-scale=1, user-scalable=no`)
}
document.documentElement.toggleAttribute('data-engine-bars', isDesktop && platform() === 'linux')
document.documentElement.toggleAttribute('data-skips-unseen', 'userAgentData' in navigator)
const target = document.getElementById('app')
if (!target) throw new Error('index.html has no #app to mount into')
if (isMobile && (await (await import('./lib/workspace/src/moved')).spacesMoved())) {
  location.reload()
  await new Promise<never>(() => undefined)
}
if ((window as { ordenOldDatabases?: boolean }).ordenOldDatabases) {
  await (await import('./lib/handoff/src/api')).carryOldDatabases().catch(() => undefined)
}
async function takenIn(into: HTMLElement): Promise<boolean> {
  const shown: Record<string, unknown>[] = []
  const { default: CopyingIn } = await loadCopyingIn()
  const inTime = after(() => shown.push(mount(CopyingIn, { target: into })), 1000)
  const taken = await (await import('./lib/workspace/src/outside')).takeIn()
  inTime()
  await Promise.all(shown.map((one) => unmount(one)))
  return taken
}
const outside: unknown = await (window as { ordenOutside?: Promise<unknown> }).ordenOutside
if (isDesktop && typeof outside === 'string' && (await takenIn(target))) {
  location.reload()
  await new Promise<never>(() => undefined)
}
if (isDesktop && (await (await import('./lib/workspace/src/former-home')).finishFormerHome())) {
  location.reload()
  await new Promise<never>(() => undefined)
}
await Reflect.get(window, 'ordenDemo')
mark('mounting')
watchFirstInput()
watchPresses()
mount(App, { target })
if (isDesktop) void invoke('page_ready').catch(() => undefined)
markPainted('shell painted')
